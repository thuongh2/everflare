import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanup, customer, fakeServer, pool } from './setup.mjs';

const N = await import('../dist/services/notify/index.js');
const { saveConfig, readConfig } = await import('../dist/services/config.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, e.message);
    return true;
  });
const sent = [];
let answer = () => [200, { ok: true, result: { message_id: '1' } }];
let server;
const order = (n, extra = '') =>
  q(
    `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, placed_at)
  VALUES ($1,'new',1,'VND','Chị Hoa','hoa@secret.vn',500000,500000,500000,500000,1,0,0,0,500000,'cod_pending','pending',${extra || 'now()'}) RETURNING order_id`,
    [n]
  ).then(r => r[0].order_id);
const events = async () =>
  (await q('SELECT event FROM notify_event WHERE done_at IS NULL ORDER BY event_id')).map(r => r.event);
const due = () => q(`UPDATE notify_message SET next_at = now()`);

before(async () => {
  server = await fakeServer((path, method, body) => {
    const [, channel, , m] = path.match(/^\/(t|z)\/bot([^/]+)\/(\w+)/) ?? [];
    const data = JSON.parse(body);
    sent.push([channel, m, data]);
    return answer(channel, m, data);
  });
  process.env.TELEGRAM_API_URL = `${server.url}/t`;
  process.env.ZALO_API_URL = `${server.url}/z`;
  await saveConfig({
    telegramToken: '111:secret-telegram',
    zaloToken: '222:secret-zalo',
    telegramChats: [
      { id: '-100', name: 'Nhóm shop' },
      { id: '5', name: 'Chủ' }
    ],
    zaloChats: [{ id: 'z1', name: 'Chủ Zalo' }],
    notifyEvents: { order_new: ['telegram', 'zalo'], order_paid: ['zalo'], order_canceled: [] }
  });
});
after(async () => {
  await server.close();
  await cleanup();
});

test('the database reports each change once, whoever made it', async () => {
  const id = await order('N1');
  await q(`UPDATE "order" SET payment_status = 'cod_captured' WHERE order_id = $1`, [id]);
  await q(`UPDATE "order" SET payment_status = 'cod_captured', shipping_note = 'x' WHERE order_id = $1`, [id]);
  await q(
    `UPDATE "order" SET shipment_status = 'delivered', status = 'canceled', payment_status = 'cod_refunded' WHERE order_id = $1`,
    [id]
  );
  assert.deepEqual((await events()).sort(), [
    'order_canceled',
    'order_delivered',
    'order_new',
    'order_paid',
    'order_refunded'
  ]);
  await q('DELETE FROM notify_event');
  const waiting = await order('N2', 'NULL');
  assert.deepEqual(await events(), [], 'an order that waits for its online payment is not news yet');
  await q('UPDATE "order" SET placed_at = now() WHERE order_id = $1', [waiting]);
  await customer('notify');
  assert.deepEqual(await events(), ['order_new', 'customer_new']);
  await q('DELETE FROM notify_event');
});

test('sends to the chosen people and channels only, once, without contact details', async () => {
  const id = await order('N3');
  await q(`UPDATE "order" SET payment_status = 'paid' WHERE order_id = $1`, [id]);
  await q(`UPDATE "order" SET status = 'canceled' WHERE order_id = $1`, [id]);
  sent.length = 0;
  await N.processNotifications();
  await N.processNotifications();
  assert.deepEqual(sent.map(s => [s[0], s[2].chat_id]).sort(), [
    ['t', '-100'],
    ['t', '5'],
    ['z', 'z1'],
    ['z', 'z1']
  ]);
  assert.match(sent[0][2].text, /Đơn mới #N3\nChị Hoa, 500\.000 ₫/);
  assert.equal(JSON.stringify(sent).includes('secret'), false);
  const info = await N.notifyInfo('7');
  assert.deepEqual([info.month.telegram, info.month.zalo, info.daily.length, info.daily.at(-1).telegram], [2, 2, 7, 2]);
  assert.equal(info.byEvent.find(e => e.event === 'order_new').zalo, 1);
});

test('waits and tries again when the service is busy; stops when it cannot help', async () => {
  await order('N4');
  answer = channel =>
    channel === 't'
      ? [429, { ok: false, error_code: 429, parameters: { retry_after: 20 } }]
      : [200, { ok: false, error_code: 429, description: 'Quota exceeded' }];
  sent.length = 0;
  await N.processNotifications();
  assert.equal(sent.filter(s => s[0] === 't').length, 1, 'the second Telegram message waits as well');
  const state = async () =>
    (await q(`SELECT channel, status, error FROM notify_message WHERE body LIKE '%#N4%' ORDER BY message_id`)).map(
      r => `${r.channel} ${r.status}`
    );
  assert.deepEqual(await state(), ['telegram queued', 'telegram queued', 'zalo failed']);
  answer = () => [200, { ok: true, result: {} }];
  await N.processNotifications();
  assert.equal(sent.filter(s => s[0] === 't').length, 1, 'not before the wait is over');
  await due();
  await N.processNotifications();
  assert.deepEqual(await state(), ['telegram sent', 'telegram sent', 'zalo failed']);
  const failed = (await N.notifyInfo('7')).recent.find(r => r.status === 'failed');
  assert.match(failed.error, /hạn mức/);
  await N.retryMessage({ id: failed.id });
  await N.processNotifications();
  assert.deepEqual(await state(), ['telegram sent', 'telegram sent', 'zalo sent']);
  await code(N.retryMessage({ id: failed.id }), 'NOT_FAILED');
  // A dead line is given up after five tries.
  await order('N5');
  answer = () => [503, { ok: false }];
  for (let i = 0; i < 12; i++) {
    await due();
    await N.processNotifications();
  }
  assert.equal(
    (await q(`SELECT DISTINCT status FROM notify_message WHERE body LIKE '%#N5%'`)).map(r => r.status).join(),
    'failed'
  );
});

test('finds people who wrote to the bot, tests a channel, hides the tokens', async () => {
  let left = 1;
  answer = (channel, m) => {
    if (m === 'getMe') return [200, { ok: true, result: { username: 'shop_bot', account_name: 'bot.shop' } }];
    if (m === 'getUpdates' && channel === 't')
      return [
        200,
        {
          ok: true,
          result: [
            { message: { chat: { id: 7, type: 'private', first_name: 'An', last_name: 'Lê' } } },
            { my_chat_member: { chat: { id: -9, type: 'group', title: 'Kho' } } }
          ]
        }
      ];
    if (m === 'getUpdates')
      return left-- > 0
        ? [
            200,
            {
              ok: true,
              result: {
                event_name: 'message.text.received',
                message: { from: { display_name: 'Bình' }, chat: { id: 'zz', chat_type: 'PRIVATE' } }
              }
            }
          ]
        : [200, { ok: false, error_code: 408 }];
    return [401, { ok: false, error_code: 401, description: 'Unauthorized' }];
  };
  assert.deepEqual((await N.findRecipients({ channel: 'telegram' })).chats, [
    { id: '7', name: 'An Lê', group: false },
    { id: '-9', name: 'Kho', group: true }
  ]);
  assert.deepEqual((await N.findRecipients({ channel: 'zalo' })).chats, [{ id: 'zz', name: 'Bình', group: false }]);
  await assert.rejects(
    N.testChannel({ channel: 'zalo' }),
    e => e.code === 'BOT_FAILED' && /Token/.test(e.message) && !/secret/.test(e.message)
  );
  assert.equal(JSON.stringify(readConfig()).includes('secret-telegram'), false);
  await code(saveConfig({ telegramChats: [{ id: 'abc; drop', name: 'x' }] }), 'BAD_CHAT_ID');
  await saveConfig({ telegramChats: [], zaloChats: [] });
  await code(N.testChannel({ channel: 'telegram' }), 'NO_RECIPIENT');
});

test('names leave the log after 30 days, the counts stay', async () => {
  const before30 = (await N.notifyInfo('90')).byEvent.reduce((n, e) => n + e.telegram + e.zalo, 0);
  await q(`UPDATE notify_message SET created_at = now() - interval '40 days'`);
  await N.forgetOldMessages();
  assert.equal((await q(`SELECT 1 FROM notify_message WHERE body <> ''`)).length, 0);
  assert.equal(
    (await N.notifyInfo('90')).byEvent.reduce((n, e) => n + e.telegram + e.zalo, 0),
    before30
  );
});
