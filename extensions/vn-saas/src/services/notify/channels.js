import { fail } from '../../lib/core.js';
import { credential } from '../config.js';

export const CHANNELS = {
  telegram: {
    name: 'Telegram',
    token: 'telegramToken',
    chats: 'telegramChats',
    api: () => process.env.TELEGRAM_API_URL || 'https://api.telegram.org',
    max: 4096
  },
  zalo: {
    name: 'Zalo',
    token: 'zaloToken',
    chats: 'zaloChats',
    api: () => process.env.ZALO_API_URL || 'https://bot-api.zaloplatforms.com',
    max: 2000
  }
};
export const channelReady = channel => Boolean(credential(CHANNELS[channel].token));

/** `retry`: seconds to wait, or false when trying again cannot help. The bot token is part of the address, so no address is ever put in a message or log. */
export class ChannelError extends Error {
  constructor(code, message, retry) {
    super(message);
    Object.assign(this, { code, retry });
  }
}
const REASONS = {
  telegram: {
    401: 'Token của bot không đúng',
    403: 'Bot bị chặn hoặc đã bị xóa khỏi nhóm',
    404: 'Token của bot không đúng',
    409: 'Bot này đang dùng webhook ở nơi khác nên không đọc được tin nhắn'
  },
  zalo: {
    401: 'Token của bot không đúng hoặc đã hết hạn',
    404: 'Token của bot không đúng',
    410: 'Người nhận không đúng',
    422: 'Bot không được phép nhắn cho người này. Người nhận cần nhắn cho bot trước',
    423: 'Tin có từ bị Zalo cấm',
    429: 'Đã hết hạn mức tin nhắn tháng này của Zalo'
  }
};
// Zalo calls its own server trouble 403. Its 429 is the monthly quota, so waiting a minute does not help.
const PASSING = {
  telegram: code => code === 429 || code >= 500,
  zalo: code => code === 403 || code === 408 || code >= 500
};

async function call(channel, method, body, seconds = 15) {
  const token = credential(CHANNELS[channel].token);
  if (!token) fail(400, 'BOT_NOT_CONFIGURED', 'Enter the bot token first');
  let data;
  let response;
  try {
    response = await fetch(`${CHANNELS[channel].api()}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(seconds * 1000)
    });
    data = await response.json();
  } catch {
    throw new ChannelError('NETWORK', `Không kết nối được ${CHANNELS[channel].name}`, 60);
  }
  if (data.ok) return data.result;
  const code = Number(data.error_code) || response.status;
  const moved = data.parameters?.migrate_to_chat_id;
  const message = moved
    ? `Nhóm đã được nâng cấp. Tìm lại người nhận và thêm nhóm này (${moved})`
    : (REASONS[channel][code] ?? String(data.description || `${CHANNELS[channel].name} báo lỗi ${code}`).slice(0, 250));
  throw new ChannelError(
    code,
    message,
    !moved && PASSING[channel](code) ? Number(data.parameters?.retry_after) || 60 : false
  );
}

export const sendText = (channel, chat, text) => {
  const max = CHANNELS[channel].max;
  return call(channel, 'sendMessage', {
    chat_id: chat,
    text: text.length > max ? `${text.slice(0, max - 1)}…` : text,
    ...(channel === 'telegram' ? { link_preview_options: { is_disabled: true } } : {})
  });
};

/** People and groups that wrote to the bot lately, so staff pick a name instead of looking up an id. */
export async function findChats(channel) {
  const me = await call(channel, 'getMe', {});
  const found = new Map();
  const add = (chat, name) => {
    if (chat?.id)
      found.set(String(chat.id), {
        id: String(chat.id),
        name: String(name || chat.id).slice(0, 100),
        group: !/^private$/i.test(chat.type ?? chat.chat_type ?? '')
      });
  };
  if (channel === 'telegram') {
    for (const u of await call(channel, 'getUpdates', { limit: 100, timeout: 0 })) {
      const chat = (u.message ?? u.channel_post ?? u.my_chat_member)?.chat;
      add(chat, chat?.title ?? [chat?.first_name, chat?.last_name].filter(Boolean).join(' '));
    }
  } else {
    // Zalo hands over one message a call, and answers 408 when there is none left.
    for (let i = 0; i < 5; i++) {
      let u;
      try {
        u = await call(channel, 'getUpdates', { timeout: '3' }, 10);
      } catch (e) {
        if (e.code === 408 || (e.code === 'NETWORK' && i > 0)) break;
        throw e;
      }
      if (!u?.message) break;
      add(u.message.chat, u.message.chat?.name ?? u.message.from?.display_name);
    }
  }
  return {
    bot: me.username ? `@${me.username}` : (me.account_name ?? me.display_name ?? me.id),
    chats: [...found.values()]
  };
}
