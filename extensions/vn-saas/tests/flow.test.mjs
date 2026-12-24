import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { createModels, fauxAssistantMessage, fauxProvider, fauxText } from '@earendil-works/pi-ai';
import { Webhook } from 'standardwebhooks';
import { cleanup, customer, fakeServer, pool } from './setup.mjs';

const { saveConfig } = await import('../dist/services/config.js');
const F = await import('../dist/services/flow/admin.js');
const N = await import('../dist/services/flow/engine.js');
const D = await import('../dist/services/flow/definition.js');
const { ACTIONS } = await import('../dist/services/flow/actions.js');
const A = await import('../dist/services/ai/chat.js');
const { letter } = await import('../dist/services/mail.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c, m) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, `${e.code}: ${e.message}`);
    if (m) assert.match(e.message, m);
    return true;
  });
const sleep = ms =>
  new Promise(r => {
    setTimeout(r, ms);
  });

let owner;
let store;
let hook;
const hits = [];
const hooks = [];
const mails = [];
let answer = 200;
let n = 0;
let smtp;
before(async () => {
  [owner] = await q('SELECT * FROM admin_user LIMIT 1');
  store = await fakeServer((url, method, raw) => {
    hits.push([method, url, raw && JSON.parse(raw)]);
    return [200, { data: {} }];
  });
  process.env.PORT = new URL(store.url).port;
  hook = await fakeServer((url, method, raw) => {
    hooks.push(raw);
    return [answer, { ok: true }];
  });
  smtp = createServer(s => {
    let data = false;
    let text = '';
    s.write('220 x\r\n');
    s.on('data', b => {
      for (const l of b.toString().split('\r\n').slice(0, -1)) {
        if (data) {
          if (l === '.') {
            data = false;
            mails.push(text);
            text = '';
            s.write('250 ok\r\n');
          } else text += `${l}\n`;
        } else if (/^DATA/i.test(l)) {
          data = true;
          s.write('354 go\r\n');
        } else if (/^QUIT/i.test(l)) s.end('221 bye\r\n');
        else s.write('250 ok\r\n');
      }
    });
    s.on('error', () => {});
  });
  await new Promise(r => {
    smtp.listen(0, '127.0.0.1', r);
  });
  await saveConfig({
    smtpHost: '127.0.0.1',
    smtpPort: smtp.address().port,
    smtpFrom: 'SẢI <shop@sai.vn>',
    telegramToken: '1:a',
    telegramChats: [{ id: '5', name: 'Lan' }]
  });
});
after(async () => {
  await N.stopQueue();
  smtp.close();
  await store.close();
  await hook.close();
  await cleanup();
});

async function order({ total = 500000, method = 'bank_transfer', email = 'hoa@test.vn', placed = true } = {}) {
  n += 1;
  return (
    await q(
      `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, payment_method, payment_method_name, placed_at)
    VALUES ($1,'new',1,'VND','Chị Hoa',$2,$3,$3,$3,$3,1,0,0,0,$3,'bank_transfer_pending','pending',$4,'Chuyển khoản',$5) RETURNING *`,
      [`F${n}`, email, total, method, placed ? new Date() : null]
    )
  )[0];
}
const flow = async (definition, on = true) => {
  const f = await F.saveFlow(null, { name: `L${(n += 1)}`, definition });
  return on ? F.switchFlow(f.id, true, owner) : f;
};
const run = async f =>
  (
    await q('SELECT r.* FROM flow_run r JOIN flow f USING (flow_id) WHERE f.uuid = $1 ORDER BY run_id DESC LIMIT 1', [
      f.id
    ])
  )[0];
const steps = async r => (await F.getRun(r.uuid)).steps.map(s => [s.label, s.status]);
const off = f => F.switchFlow(f.id, false, owner);
const rule = (field, op, value) => ({ field, op, value });

test('a definition is checked, and unknown parts are dropped', async () => {
  const bad = (d, m) =>
    code(
      Promise.resolve().then(() => D.clean(d)),
      'FLOW_INVALID',
      m
    );
  await bad({ trigger: 'x' });
  await bad({ trigger: 'order_new', steps: [{ type: 'do', action: 'refund' }] }, /chọn việc/);
  await bad(
    { trigger: 'customer_new', steps: [{ type: 'do', action: 'cancel_order', input: { reason: 'x' } }] },
    /không dùng được/
  );
  await bad({
    trigger: 'order_new',
    steps: [{ type: 'if', rules: [rule('order.total', 'has', 'x')], yes: [], no: [] }]
  });
  await bad({
    trigger: 'order_new',
    steps: [{ type: 'if', rules: [rule('constructor', 'eq', 'x')], yes: [], no: [] }]
  });
  await bad({ trigger: 'order_new', steps: [{ type: 'wait', amount: 91, unit: 'day' }] });
  await bad({ trigger: 'schedule', schedule: { every: 'day', time: '25:00' }, steps: [] });
  await bad(
    { trigger: 'order_new', steps: [{ type: 'do', action: 'order_note', input: { text: '{{ order.number' } }] },
    /\{\{/
  );
  await bad({ trigger: 'order_new', steps: Array.from({ length: 51 }, () => ({ type: 'stop' })) }, /50/);
  const d = D.clean({
    trigger: 'order_new',
    evil: 1,
    steps: [{ id: 'a', type: 'do', action: 'order_note', input: { text: 'x', more: 1 }, x: 2 }]
  });
  assert.deepEqual(d, {
    trigger: 'order_new',
    steps: [{ id: 'a', type: 'do', action: 'order_note', input: { text: 'x' } }]
  });
  assert.equal(D.cronOf({ every: 'week', time: '07:05', day: 1 }), '5 7 * * 1');
  for (const t of (await F.catalog()).templates) if (t.key !== 'webhook') D.clean(t.definition);
  assert.ok(!Object.keys(ACTIONS).some(k => /refund|paid|einvoice/.test(k)), 'money is confirmed by people');
});

test('an event starts it, the right branch runs, text is filled in, and the trail is kept', async () => {
  const f = await flow({
    trigger: 'order_new',
    steps: [
      {
        type: 'if',
        match: 'all',
        rules: [rule('order.total', 'gte', 1000000), rule('customer.name', 'has', 'hoa')],
        yes: [
          {
            type: 'do',
            action: 'notify',
            input: { channel: 'all', text: 'Lớn {{ order.number }} {{ order.total | money }}' }
          }
        ],
        no: [{ type: 'do', action: 'order_note', input: { text: 'Nhỏ: {{ customer.name }}' } }]
      },
      {
        type: 'do',
        action: 'email',
        input: { to: 'customer', subject: 'Đơn {{ order.number }}\r\nBcc: x@y.z', text: 'Chào {{ customer.name }}' }
      }
    ]
  });
  const big = await order({ total: 2000000 });
  await N.takeEvents();
  let r = await run(f);
  assert.equal(await N.advance(r.run_id), null);
  r = await run(f);
  assert.equal(r.status, 'done');
  assert.equal(r.subject, `Đơn #${big.order_number}`);
  assert.deepEqual(await steps(r), [
    ['Điều kiện: đúng', 'done'],
    ['Nhắn Telegram, Zalo cho nhân viên', 'done'],
    ['Gửi email', 'done']
  ]);
  assert.equal(
    (await q(`SELECT body FROM notify_message WHERE event = 'workflow'`))[0].body,
    `Lớn ${big.order_number} 2.000.000 ₫`
  );
  assert.match(mails.at(-1), /To: hoa@test\.vn/);
  assert.doesNotMatch(mails.at(-1), /^Bcc:/m);
  const small = await order();
  await N.takeEvents();
  r = await run(f);
  await N.advance(r.run_id);
  assert.match(
    (await q('SELECT comment FROM order_activity WHERE order_activity_order_id = $1', [small.order_id]))
      .map(x => x.comment)
      .join(),
    /Nhỏ: Chị Hoa/
  );
  assert.equal(await N.advance(r.run_id), null);
  assert.equal((await steps(r)).length, 3, 'a second job for a finished run does nothing');
  await order({ placed: false });
  await N.takeEvents();
  assert.equal((await q('SELECT count(*)::int n FROM flow_run'))[0].n, 2, 'an unpaid online order is not new yet');
  await off(f);
  await order();
  assert.equal(
    (await q('SELECT count(*)::int n FROM flow_event'))[0].n,
    0,
    'nothing is collected for a workflow that is off'
  );
});

test('after a wait the facts are read again; editing does not change a run; switching off ends it', async () => {
  const d = {
    trigger: 'order_new',
    steps: [
      { type: 'wait', amount: 2, unit: 'day' },
      {
        type: 'if',
        match: 'all',
        rules: [rule('order.payment', 'eq', 'waiting')],
        yes: [{ type: 'do', action: 'cancel_order', input: { reason: 'Quá hạn' } }],
        no: [{ type: 'stop' }]
      }
    ]
  };
  const f = await flow(d);
  const o = await order();
  const o2 = await order();
  await N.takeEvents();
  const [r, r2] = await q('SELECT r.* FROM flow_run r JOIN flow f USING (flow_id) WHERE f.uuid = $1 ORDER BY run_id', [
    f.id
  ]);
  assert.deepEqual(await N.advance(r.run_id), { after: 172800, tries: 0 });
  await N.advance(r2.run_id);
  assert.equal((await run(f)).status, 'waiting');
  await F.saveFlow(f.id, { name: 'Sửa', definition: { trigger: 'order_new', steps: [{ type: 'stop' }] } });
  await q(`UPDATE "order" SET payment_status = 'momo_captured' WHERE order_id = $1`, [o.order_id]);
  hits.length = 0;
  await N.advance(r.run_id);
  assert.deepEqual(
    (await steps(r)).map(s => s[0]),
    ['Chờ 2 ngày', 'Điều kiện: sai', 'Dừng']
  );
  assert.equal(hits.length, 0, 'it was paid meanwhile');
  await N.advance(r2.run_id);
  assert.deepEqual(
    hits.map(h => [h[0], h[1], h[2].reason]),
    [['POST', `/api/orders/${o2.uuid}/cancel`, 'Quá hạn']]
  );
  await F.saveFlow(f.id, { name: 'x', definition: d });
  await order();
  await N.takeEvents();
  const r3 = await run(f);
  await N.advance(r3.run_id);
  await off(f);
  assert.equal((await run(f)).status, 'stopped');
  assert.equal(await N.advance(r3.run_id), null);
});

test('webhooks are signed; a server that is down is tried again, a refusal is not', async () => {
  const f = await flow({
    trigger: 'order_new',
    steps: [
      { type: 'do', action: 'webhook', name: 'kho', input: { url: hook.url } },
      { type: 'do', action: 'order_note', input: { text: 'Kho: {{ steps.kho.status }}' } }
    ]
  });
  await order();
  await N.takeEvents();
  let r = await run(f);
  answer = 503;
  assert.deepEqual(await N.advance(r.run_id), { after: 30, tries: 1 });
  assert.equal((await run(f)).status, 'queued');
  assert.deepEqual(await N.advance(r.run_id, { tries: 1 }), { after: 120, tries: 2 });
  await N.advance(r.run_id, { tries: 2 });
  assert.equal(await N.advance(r.run_id, { tries: 3 }), null);
  assert.equal((await run(f)).status, 'failed');
  assert.equal((await q(`SELECT count(*)::int n FROM notify_event WHERE event = 'flow_failed'`))[0].n, 1);
  answer = 200;
  await F.answerRun(r.uuid, 'go');
  await N.advance(r.run_id);
  r = await run(f);
  assert.equal(r.status, 'done');
  assert.equal((await steps(r)).at(-1)[1], 'done');
  const { secret } = await F.catalog();
  const at = new Date();
  const wh = new Webhook(secret);
  const body = hooks.at(-1);
  assert.equal(JSON.parse(body).type, 'order_new');
  wh.verify(body, {
    'webhook-id': 'm',
    'webhook-timestamp': String(Math.floor(at / 1000)),
    'webhook-signature': wh.sign('m', at, body)
  });
  answer = 400;
  await order();
  await N.takeEvents();
  r = await run(f);
  assert.equal(await N.advance(r.run_id), null);
  assert.equal((await run(f)).status, 'failed');
  answer = 200;
  await code(F.answerRun(r.uuid, 'stop'), 'RUN_CHANGED');
  await off(f);
  await code(F.answerRun(r.uuid, 'go'), 'RUN_CHANGED');
});

test('a crash in the middle: a webhook is repeated, an email is left for a person', async () => {
  for (const [action, input, ends] of [
    ['webhook', { url: hook.url }, 'done'],
    ['email', { to: 'customer', subject: 's', text: 't' }, 'failed']
  ]) {
    const f = await flow({ trigger: 'order_new', steps: [{ id: 'one', type: 'do', action, input }] });
    await order();
    await N.takeEvents();
    const r = await run(f);
    const sent = mails.length;
    await q(`UPDATE flow_run SET status = 'running', position = 'one' WHERE run_id = $1`, [r.run_id]);
    await q(`INSERT INTO flow_step (run_id, node, label, status) VALUES ($1,'one','x','running')`, [r.run_id]);
    assert.equal(await N.advance(r.run_id), null);
    assert.equal((await run(f)).status, 'running', 'only the job that took over may go on');
    await N.advance(r.run_id, { crashed: true });
    assert.equal((await run(f)).status, ends);
    assert.equal(mails.length, sent);
    await off(f);
  }
});

test('coupons, marketing consent and guests', async () => {
  const f = await flow({
    trigger: 'order_new',
    steps: [
      {
        type: 'do',
        action: 'coupon',
        name: 'ma',
        input: { prefix: 'CAMON', type: 'percent', value: 10, days: 30, uses: 1 }
      },
      {
        type: 'do',
        action: 'email',
        input: { to: 'customer', subject: 'x', text: 'Mã {{ steps.ma.code }}', marketing: true }
      }
    ]
  });
  const c = await customer();
  const o = await order();
  hits.length = 0;
  await N.takeEvents();
  let r = await run(f);
  await N.advance(r.run_id);
  assert.match(hits[0][2].coupon, /^CAMON-[0-9A-F]{8}$/);
  assert.equal(Number(hits[0][2].max_uses_time_per_coupon), 1);
  assert.deepEqual((await steps(r)).at(-1), ['Gửi email', 'skipped']);
  await q('UPDATE "order" SET customer_id = $1, placed_at = NULL WHERE order_id = $2', [c.customer_id, o.order_id]);
  await q(`INSERT INTO vn_consent (customer_id, purpose, granted, policy_version) VALUES ($1,'marketing',true,'1')`, [
    c.customer_id
  ]);
  await q('UPDATE "order" SET placed_at = now() WHERE order_id = $1', [o.order_id]);
  await N.takeEvents();
  r = await run(f);
  await N.advance(r.run_id);
  assert.deepEqual((await steps(r)).at(-1), ['Gửi email', 'failed'], 'an advertising email must name its sender');
  await saveConfig({
    legalName: 'Cửa hàng A',
    legalPhone: '0900000000',
    legalEmail: 'a@shop.vn',
    legalAddress: '1 Lê Lợi'
  });
  await q('UPDATE "order" SET placed_at = NULL WHERE order_id = $1', [o.order_id]);
  await q('UPDATE "order" SET placed_at = now() WHERE order_id = $1', [o.order_id]);
  await N.takeEvents();
  r = await run(f);
  await N.advance(r.run_id);
  assert.deepEqual((await steps(r)).at(-1), ['Gửi email', 'done']);
  assert.match(JSON.stringify(mails.at(-1)), /khong-nhan-quang-cao|QC/);
  await off(f);
  assert.doesNotMatch(letter('<img src=x onerror=1> https://a.vn/x?b=1&c=2.'), /<img/);
  assert.match(letter('https://a.vn/x?b=1&c=2.'), /href="https:\/\/a\.vn\/x\?b=1&amp;c=2"/);
});

test('trying it out does nothing; loops stop; a disabled account stops the action', async () => {
  const d = {
    trigger: 'order_new',
    steps: [
      { type: 'wait', amount: 1, unit: 'day' },
      {
        type: 'do',
        action: 'coupon',
        name: 'm',
        input: { prefix: 'AB', type: 'amount', value: 1000, days: 1, uses: 1 }
      },
      { type: 'do', action: 'email', input: { to: 'customer', subject: 'x', text: '{{ steps.m.code }}' } },
      { type: 'do', action: 'cancel_order', input: { reason: 'x' } },
      { type: 'do', action: 'webhook', input: { url: hook.url } }
    ]
  };
  hits.length = 0;
  const sent = [mails.length, hooks.length];
  const t = await F.testFlow({ definition: d });
  assert.equal(t.steps.length, 5);
  assert.ok(
    t.steps.every(s => s.status === 'done'),
    JSON.stringify(t.steps)
  );
  assert.deepEqual([hits.length, mails.length, hooks.length], [0, ...sent]);
  const f = await flow({
    trigger: 'order_new',
    steps: [{ type: 'do', action: 'cancel_order', input: { reason: 'x' } }]
  });
  const o = await order();
  await q('DELETE FROM flow_event');
  for (let i = 0; i < 9; i += 1) await q(`SELECT flow_add('order_new', $1)`, [o.order_id]);
  await N.takeEvents();
  const all = await q('SELECT r.* FROM flow_run r JOIN flow f USING (flow_id) WHERE f.uuid = $1 ORDER BY run_id', [
    f.id
  ]);
  assert.deepEqual(
    all.map(r => r.status),
    ['queued', 'queued', 'queued', 'queued', 'queued', 'skipped']
  );
  await q('UPDATE admin_user SET status = false WHERE admin_user_id = $1', [owner.admin_user_id]);
  await N.advance(all[0].run_id);
  await q('UPDATE admin_user SET status = true WHERE admin_user_id = $1', [owner.admin_user_id]);
  assert.match((await F.getRun(all[0].uuid)).error, /không còn hoạt động/);
  await code(F.removeFlow(f.id), 'FLOW_ON');
  await off(f);
  await F.removeFlow(f.id);
  await code(F.getFlow(f.id), 'NOT_FOUND');
});

test('AI drafts a workflow, and gets one chance to repair it', async () => {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const asked = [];
  A.useModel({
    model: faux.getModel(),
    stream: (m, ctx, o) => {
      asked.push(ctx);
      return models.streamSimple(m, ctx, o);
    }
  });
  const say = t => fauxAssistantMessage([fauxText(t)]);
  const good = JSON.stringify({
    name: 'Báo đơn',
    definition: {
      trigger: 'order_paid',
      steps: [{ type: 'do', action: 'notify', input: { channel: 'all', text: '{{ order.number }}' } }]
    }
  });
  faux.setResponses([say('{"definition":{"trigger":"sai"}}'), say(`Đây:\n${good}`)]);
  const d = await F.draftFlow({ text: 'báo khi có tiền' });
  assert.equal(d.definition.trigger, 'order_paid');
  assert.equal(asked.length, 2);
  assert.match(asked[1].messages[0].content, /Lỗi: /);
  faux.setResponses([say('không'), say('không')]);
  await code(F.draftFlow({ text: 'x' }), 'AI_DRAFT_FAILED');
});

test('the real queue: runs, waits and the clock', async () => {
  const f = await flow({
    trigger: 'order_new',
    steps: [
      { type: 'wait', amount: 1, unit: 'minute' },
      { type: 'do', action: 'order_note', input: { text: 'sau khi chờ' } }
    ]
  });
  const s = await flow({
    trigger: 'schedule',
    schedule: { every: 'day', time: '08:00' },
    steps: [{ type: 'do', action: 'notify', input: { channel: 'all', text: 'Hôm qua {{ report.yesterday_orders }}' } }]
  });
  await order();
  await N.tick();
  for (let i = 0; i < 40 && (await run(f)).status !== 'waiting'; i += 1) await sleep(250);
  assert.equal((await run(f)).status, 'waiting');
  assert.deepEqual(
    (await q('SELECT cron, timezone FROM flowq.schedule')).map(x => [x.cron, x.timezone]),
    [['0 8 * * *', 'Asia/Ho_Chi_Minh']]
  );
  await q(`UPDATE flowq.job SET start_after = now() WHERE name = 'flow-run' AND state = 'created'`);
  for (let i = 0; i < 40 && (await run(f)).status !== 'done'; i += 1) await sleep(250);
  assert.equal((await run(f)).status, 'done');
  await F.runNow(s.id);
  await N.tick();
  for (let i = 0; i < 40 && (await run(s)).status !== 'done'; i += 1) await sleep(250);
  assert.equal((await run(s)).status, 'done');
  await off(s);
  await N.tick();
  assert.equal((await q('SELECT count(*)::int n FROM flowq.schedule'))[0].n, 0);
  await off(f);
});
