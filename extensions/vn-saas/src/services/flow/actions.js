import { adBlocked, adPreview, sendAd } from '../legal/ads.js';
import { addOrderActivityLog } from '@evershop/evershop/oms/services';
import { randomBytes } from 'node:crypto';
import { Liquid } from 'liquidjs';
import { Webhook } from 'standardwebhooks';
import { one, pool, settings } from '../../lib/core.js';
import { adminTools } from '../ai/adminTools.js';
import { ask } from '../ai/chat.js';
import { mailReady, sendMail } from '../mail.js';
import { forward } from '../warehouse.js';
import { CHANNELS, channelReady } from '../notify/channels.js';

/** Text with {{ order.number }} in it. Limits keep a bad template from holding up the queue. */
export const liquid = new Liquid({
  strictFilters: true,
  ownPropertyOnly: true,
  parseLimit: 2e4,
  renderLimit: 500,
  memoryLimit: 1e6,
  outputEscape: undefined,
  relativeReference: false,
  partials: {},
  layouts: {}
});
liquid.registerFilter('money', v => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`);

/** Something that trying again cannot fix. */
export class Final extends Error {}
const tool = (name, args, { api, user }) => {
  const found = adminTools.find(x => x.name === name);
  return Promise.resolve(found.risk?.(args)).then(() => found.run(args, { api, user }));
};
const secret = async () => (await one(pool, 'SELECT secret FROM flow_secret LIMIT 1')).secret;
const text = (key, label, o = {}) => ({ key, label, type: 'text', max: 300, required: true, ...o });
const long = (key, label, o = {}) => ({ key, label, type: 'long', max: 5000, required: true, ...o });
const number = (key, label, min, max, o = {}) => ({ key, label, type: 'number', min, max, required: true, ...o });
const pick = (key, label, options) => ({ key, label, type: 'choice', options, required: true });

/**
 * What a workflow can do. `run` gets filled-in fields and returns { detail, output, skipped }.
 * `again`: safe to repeat after a crash in the middle. Everything else is then left for a person, so nothing happens twice.
 * Payments, refunds and e-invoices are left out on purpose: a person confirms those.
 */
export const ACTIONS = {
  notify: {
    label: 'Nhắn Telegram, Zalo cho nhân viên',
    note: 'Gửi tới những người đã chọn ở Cài đặt, Thông báo.',
    fields: [
      pick('channel', 'Gửi qua', { all: 'Mọi kênh đã cài', telegram: 'Telegram', zalo: 'Zalo' }),
      long('text', 'Nội dung')
    ],
    run: async ({ channel, text: body }) => {
      const s = settings();
      const to = Object.keys(CHANNELS)
        .filter(c => (channel === 'all' || channel === c) && channelReady(c))
        .flatMap(c => s[CHANNELS[c].chats].map(chat => [c, chat]));
      if (!to.length) throw new Final('Chưa có bot hoặc người nhận. Cài ở Cài đặt, Thông báo');
      for (const [c, chat] of to)
        await pool.query(
          `INSERT INTO notify_message (event, channel, chat_id, chat_name, body) VALUES ('workflow',$1,$2,$3,$4)`,
          [c, chat.id, chat.name, body]
        );
      return { detail: `Gửi tới ${to.map(([, chat]) => chat.name).join(', ')}:\n${body}` };
    }
  },
  email: {
    label: 'Gửi email',
    note: 'Cần cài máy chủ email ở Cài đặt, Thông báo.',
    fields: [
      pick('to', 'Gửi cho', { customer: 'Khách', other: 'Địa chỉ khác' }),
      text('address', 'Địa chỉ email', { required: false, when: ['to', 'other'] }),
      text('subject', 'Tiêu đề'),
      long('text', 'Nội dung'),
      { key: 'marketing', label: 'Đây là email quảng cáo: chỉ gửi cho khách đã đồng ý nhận tiếp thị', type: 'yesno' }
    ],
    run: async ({ to, address, subject, text: body, marketing }, { ctx, dry }) => {
      const email = to === 'customer' ? ctx.data.customer?.email : address;
      if (!email)
        return to === 'customer'
          ? { skipped: true, detail: 'Không có email của khách' }
          : Promise.reject(new Final('Chưa điền địa chỉ email'));
      if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new Final(`Email không hợp lệ: ${email}`);
      if (to === 'customer' && marketing) {
        const no = await adBlocked(email, ctx.customerId);
        if (no?.skip) return { skipped: true, detail: no.why };
        if (no) throw new Final(no.why);
        if (!dry) {
          if (!mailReady()) throw new Final('Chưa cài máy chủ email. Cài ở Cài đặt, Thông báo');
          await sendAd({ to: email, customerId: ctx.customerId, subject, text: body });
        }
        const ad = adPreview({ subject, text: body });
        return { detail: `Gửi tới ${email}\n${ad.subject}\n\n${ad.text}` };
      }
      if (!dry) {
        if (!mailReady()) throw new Final('Chưa cài máy chủ email. Cài ở Cài đặt, Thông báo');
        await sendMail({ to: email, subject, text: body });
      }
      return { detail: `Gửi tới ${email}\n${subject}\n\n${body}` };
    }
  },
  webhook: {
    label: 'Gọi webhook',
    note: 'POST dữ liệu JSON tới hệ thống khác, ký theo chuẩn Standard Webhooks.',
    again: true,
    fields: [text('url', 'Địa chỉ (https://…)', { max: 500 })],
    run: async ({ url }, { ctx, id, event, dry }) => {
      if (!URL.canParse(url) || !['https:', 'http:'].includes(new URL(url).protocol))
        throw new Final('Địa chỉ webhook không hợp lệ');
      const at = new Date();
      const body = JSON.stringify({ type: event, timestamp: at.toISOString(), data: ctx.data });
      if (dry) return { detail: `POST ${url}\n${body}` };
      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(15e3),
          body,
          headers: {
            'content-type': 'application/json',
            'webhook-id': id,
            'webhook-timestamp': String(Math.floor(at / 1000)),
            'webhook-signature': new Webhook(await secret()).sign(id, at, body)
          }
        });
      } catch (e) {
        throw new Error(`Không kết nối được ${new URL(url).host}: ${e.cause?.code ?? e.name}`);
      }
      const said = (await response.text().catch(() => '')).slice(0, 300);
      if (!response.ok)
        throw new (response.status >= 500 || [408, 429].includes(response.status) ? Error : Final)(
          `${new URL(url).host} trả về ${response.status}. ${said}`
        );
      return {
        detail: `${new URL(url).host} trả về ${response.status}`,
        output: { status: response.status, body: said }
      };
    }
  },
  coupon: {
    label: 'Tạo mã giảm giá riêng',
    note: 'Mỗi lần chạy tạo một mã mới. Dùng ở bước sau bằng {{ steps.TÊN.code }}.',
    fields: [
      text('prefix', 'Chữ đầu của mã', { max: 12, pattern: '^[A-Za-z0-9]{2,12}$' }),
      pick('type', 'Giảm theo', { percent: 'Phần trăm', amount: 'Số tiền' }),
      number('value', 'Mức giảm', 1, 1e8),
      number('min_order', 'Đơn tối thiểu (₫)', 0, 1e9, { required: false }),
      number('days', 'Có hạn trong (ngày)', 1, 365),
      number('uses', 'Số lần dùng', 1, 1000)
    ],
    run: async (v, { dry, ...who }) => {
      const code = `${v.prefix}-${randomBytes(4).toString('hex')}`.toUpperCase();
      const ends = new Date(Date.now() + 7 * 3600e3 + v.days * 864e5).toISOString().slice(0, 10);
      if (!dry)
        await tool(
          'create_coupon',
          {
            code,
            type: v.type,
            value: v.value,
            ...(v.min_order ? { min_order: v.min_order } : {}),
            max_uses: v.uses,
            ends
          },
          who
        );
      return {
        detail: `Mã ${code}, giảm ${v.type === 'percent' ? `${v.value}%` : `${v.value.toLocaleString('vi-VN')} ₫`}, hết hạn ${ends.split('-').reverse().join('/')}`,
        output: { code, ends: ends.split('-').reverse().join('/') }
      };
    }
  },
  order_note: {
    label: 'Ghi vào lịch sử đơn',
    kinds: ['order'],
    fields: [text('text', 'Nội dung', { max: 500 })],
    run: async ({ text: body }, { ctx, dry }) => {
      if (!dry) await addOrderActivityLog(ctx.orderId, body, false, pool);
      return { detail: body };
    }
  },
  confirm_order: {
    label: 'Xác nhận đơn',
    note: 'Đơn chuyển sang bước lấy hàng ở Kho. Đơn chuyển khoản chưa có tiền thì không xác nhận được.',
    kinds: ['order'],
    fields: [],
    run: async (_, { ctx, dry, user }) => {
      if (ctx.data.order.step !== 'confirm') return { skipped: true, detail: 'Đơn không còn chờ xác nhận' };
      if (!dry) {
        const { uuid } = await one(pool, 'SELECT uuid FROM "order" WHERE order_id = $1', [ctx.orderId]);
        try {
          await forward(uuid, 'confirm', user.email);
        } catch (e) {
          throw e.status ? new Final(e.code === 'ORDER_NOT_PAID_YET' ? 'Đơn chưa nhận được tiền' : e.message) : e;
        }
      }
      return { detail: `Xác nhận đơn #${ctx.data.order.number}` };
    }
  },
  cancel_order: {
    label: 'Hủy đơn',
    note: 'Hàng trở lại kho. EverShop không cho hủy đơn đã thanh toán hoặc đang giao.',
    kinds: ['order'],
    fields: [text('reason', 'Lý do')],
    run: async ({ reason }, { ctx, dry, ...who }) => {
      if (ctx.data.order.canceled) return { skipped: true, detail: 'Đơn đã hủy trước đó' };
      if (ctx.data.order.payment !== 'waiting') throw new Final('Đơn không còn chờ thanh toán nên không tự hủy');
      if (!dry) await tool('cancel_order', { order_number: ctx.data.order.number, reason }, who);
      return { detail: `Hủy đơn #${ctx.data.order.number}: ${reason}` };
    }
  },
  product_sale: {
    label: 'Bật hoặc tắt bán sản phẩm',
    kinds: ['product'],
    again: true,
    fields: [pick('state', 'Trạng thái', { off: 'Tắt bán', on: 'Bật bán' })],
    run: async ({ state }, { ctx, dry, ...who }) => {
      if (!dry) await tool('show_or_hide_products', { skus: [ctx.sku], on_sale: state === 'on' }, who);
      return { detail: `${state === 'on' ? 'Bật' : 'Tắt'} bán ${ctx.sku}` };
    }
  },
  ai: {
    label: 'Nhờ AI viết',
    note: 'Dùng mô hình ở Cài đặt, Trợ lý AI. Kết quả dùng ở bước sau bằng {{ steps.TÊN.text }}. Nội dung yêu cầu được gửi tới nhà cung cấp AI.',
    again: true,
    fields: [long('prompt', 'Yêu cầu', { max: 3000 })],
    run: async ({ prompt }, { dry }) => {
      const out = dry
        ? '(AI viết khi chạy thật)'
        : (
            await ask(
              'Bạn viết nội dung cho một cửa hàng Việt Nam. Chỉ trả về đúng nội dung được yêu cầu, bằng văn bản thường, không Markdown, không giải thích.',
              prompt
            )
          ).trim();
      return { detail: `Yêu cầu: ${prompt}\n\n${out}`, output: { text: out } };
    }
  }
};
export const actionsFor = kind =>
  Object.entries(ACTIONS)
    .filter(([, a]) => !a.kinds || a.kinds.includes(kind))
    .map(([key, { label, note, fields }]) => ({ key, label, note, fields }));
