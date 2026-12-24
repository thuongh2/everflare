import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { cleanup, pool } from './setup.mjs';

const { due } = await import('../dist/services/due.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const next = () => new Date(Date.now() + 3600e3);
const ask = async () =>
  Object.fromEntries((await due({ poll: 5, next })).map(d => [d.name, (d.at - Date.now()) / 60000]));
const near = (value, minutes, slack = 0.5) =>
  assert.ok(Math.abs(value - minutes) < slack, `${value} is not about ${minutes}`);
after(cleanup);

let n = 0;
const order = async minutes =>
  (
    await q(
      `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, payment_method, payment_method_name, created_at)
  VALUES ($1,'new',1,'VND','Hoa','hoa@test.vn',1000,1000,1000,1000,1,0,0,0,1000,'pending','pending','payos','x', now() - make_interval(mins => $2)) RETURNING order_id`,
      [`D${(n += 1)}`, minutes]
    )
  )[0].order_id;
const link = (id, age, left) =>
  q(
    `INSERT INTO saas_payment_link (order_code, provider, ref, order_id, amount, status, created_at, expires_at) VALUES ($1::bigint,'payos',$1::text,$2,1000,'open', now() - make_interval(mins => $3), now() + make_interval(mins => $4))`,
    [++n, id, age, left]
  );

test('an empty store has nothing due', async () => assert.deepEqual(await ask(), {}));

test('payment links: asked less and less, sooner when ended, and goods are kept for the hold time', async () => {
  const id = await order(1);
  await link(id, 1, 14);
  let d = await ask();
  near(d.pay_ask, 5);
  near(d.pay_end, 24);
  near(d.hold_end, 59);
  await q(`UPDATE saas_payment_link SET created_at = now() - interval '40 minutes'`);
  near((await ask()).pay_ask, 20);
  await q(`UPDATE saas_payment_link SET expires_at = now() - interval '1 minute'`);
  near((await ask()).pay_ask, 5);
  await q(
    `UPDATE saas_payment_link SET created_at = now() - interval '5 days', expires_at = now() - interval '4 days'`
  );
  near((await ask()).pay_ask, 720);
  await q(`UPDATE saas_payment_link SET status = 'closed'`);
  d = await ask();
  assert.equal(d.pay_ask, undefined);
  near(d.hold_end, 59);
  await q(`UPDATE "order" SET status = 'canceled'`);
  assert.deepEqual(await ask(), {});
});

test('workflows: waiting runs, new events and clocks', async () => {
  const [f] = await q(
    `INSERT INTO flow (name, trigger, definition, active) VALUES ('x','schedule',$1,true) RETURNING flow_id`,
    [JSON.stringify({ trigger: 'schedule', schedule: { every: 'day', time: '08:00' }, steps: [] })]
  );
  near((await ask()).flow_schedule, 60);
  await q(`UPDATE flow SET active = false`);
  await q(
    `INSERT INTO flow_run (flow_id, event, definition, status, resume_at) VALUES ($1,'x','{}','waiting', now() + interval '3 hours')`,
    [f.flow_id]
  );
  near((await ask()).flow, 180);
  await q(`DELETE FROM flow_run`);
  await q(`INSERT INTO flow_event (event, ref) VALUES ('order_created', 1)`);
  near((await ask()).flow_event, 0);
  await q(`DELETE FROM flow_event`);
});

test('a notification without a connected bot does not keep the store awake', async () => {
  await q(`INSERT INTO notify_message (event, channel, chat_id, body) VALUES ('x','telegram','1','x')`);
  assert.equal((await ask()).notify, undefined);
});
