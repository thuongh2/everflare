import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanup, pool } from './setup.mjs';

process.env.VN_DEMO = 'true';
const { cancelOrder, CANONICAL_SHIPMENT_STATUSES, registerShipmentStatus } =
  await import('@evershop/evershop/oms/services');
const W = await import('../dist/services/warehouse.js');
const Demo = await import('../dist/services/demo.js');
const { LABELS, usable } = await import('../dist/services/pay/providers.js');
const { registerPayments } = await import('../dist/services/pay/register.js');
const { default: oms } = await import(
  new URL(
    './modules/oms/bootstrap.js',
    import.meta.resolve('@evershop/evershop/lib/helpers').replace('/lib/helpers.js', '/')
  ).href
);
const { default: cod } = await import(
  new URL(
    './modules/cod/bootstrap.js',
    import.meta.resolve('@evershop/evershop/lib/helpers').replace('/lib/helpers.js', '/')
  ).href
);
const { today } = await import('../dist/services/today.js');
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, e.message);
    return true;
  });
const ME = 'kho@test.vn';
let shirt;
let n = 0;
before(async () => {
  // EverShop's own statuses first, then ours, as at start-up.
  await oms();
  await cod();
  registerPayments();
  Demo.registerDemo();
  for (const [code, detail] of Object.entries(CANONICAL_SHIPMENT_STATUSES))
    if (['in_transit', 'out_for_delivery', 'attempt_fail', 'returned'].includes(code))
      registerShipmentStatus(code, detail);
  [shirt] = await q(
    `INSERT INTO product (type, sku, price, status, visibility, weight) VALUES ('simple','AO-1',200000,true,true,0.2) RETURNING *`
  );
  await q('INSERT INTO product_description (product_description_product_id, name, url_key) VALUES ($1,$2,$3)', [
    shirt.product_id,
    'Áo thử',
    'ao-thu'
  ]);
  await q(
    'INSERT INTO product_inventory (product_inventory_product_id, qty, manage_stock, stock_availability) VALUES ($1,10,true,true)',
    [shirt.product_id]
  );
});
after(cleanup);
const qty = async () =>
  (await q('SELECT qty FROM product_inventory WHERE product_inventory_product_id = $1', [shirt.product_id]))[0].qty;
async function order({ method = 'cod', payment = 'cod_pending', placed = true, count = 2 } = {}) {
  const total = 200000 * count;
  const [o] = await q(
    `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, payment_method, payment_method_name, placed_at)
    VALUES ($1,'new',1,'VND','Hoa','hoa@test.vn',$2,$2,$2,$2,$3,0,0,0,$2,$4,'pending',$5,'x',$6) RETURNING *`,
    [`K${(n += 1)}`, total, count, payment, method, placed ? new Date() : null]
  );
  const [a] = await q(
    `INSERT INTO order_address (recipient, telephone, address_line_1, locality, administrative_area, country) VALUES ('Hoa','0901234567','1 Đường Thử','Quận 1','Hồ Chí Minh','VN') RETURNING order_address_id`
  );
  await q('UPDATE "order" SET shipping_address_id = $2 WHERE order_id = $1', [o.order_id, a.order_address_id]);
  await q(
    `INSERT INTO order_item (order_item_order_id, product_id, product_sku, product_name, product_price, product_price_incl_tax, qty, final_price, final_price_incl_tax, tax_percent, tax_amount, tax_amount_before_discount, discount_amount, line_total, line_total_with_discount, line_total_incl_tax, line_total_with_discount_incl_tax)
    VALUES ($1,$2,'AO-1','Áo thử',200000,200000,$3,200000,200000,0,0,0,0,$4,$4,$4,$4)`,
    [o.order_id, shirt.product_id, count, total]
  );
  return o;
}
const stepOf = async o => (await q('SELECT step FROM vn_fulfilment WHERE order_id = $1', [o.order_id]))[0]?.step;
const next = (o, step) => W.act(o.uuid, { do: 'next', step }, ME);
const parcel = async o =>
  (await q('SELECT * FROM shipment WHERE shipment_order_id = $1 ORDER BY shipment_id DESC LIMIT 1', [o.order_id]))[0];
const toRoad = async o => {
  await next(o, 'confirm');
  await next(o, 'pick');
  await next(o, 'pack');
  await W.act(o.uuid, { do: 'send', carrier: 'giao_thu' }, ME);
  return parcel(o);
};

test('cash on delivery, from the order to the settled cash', async () => {
  const o = await order();
  assert.equal(await stepOf(o), 'confirm');
  await W.act(o.uuid, { do: 'called', note: 'Không nghe máy' }, ME);
  assert.equal((await W.board('confirm')).orders[0].calls, 1);
  await code(next(o, 'pick'), 'STEP_CHANGED');
  await next(o, 'confirm');
  await code(next(o, 'confirm'), 'STEP_CHANGED');
  assert.deepEqual(
    (await W.pickList()).map(p => [p.id, p.qty]),
    [['AO-1', 2]]
  );
  await next(o, 'pick');
  await W.act(o.uuid, { do: 'back' }, ME);
  assert.equal(await stepOf(o), 'pick');
  await next(o, 'pick');
  await next(o, 'pack');
  await code(W.act(o.uuid, { do: 'send', carrier: 'custom' }, ME), 'INVALID_INPUT'); // a carrier without labels needs a code
  await code(W.act(o.uuid, { do: 'send', carrier: 'nope', code: 'x' }, ME), 'INVALID_INPUT');
  await W.act(o.uuid, { do: 'send', carrier: 'giao_thu' }, ME);
  const h = await parcel(o);
  assert.match(h.tracking_number, /^THU/);
  assert.equal(await stepOf(o), 'sent');
  await code(W.moveParcel(h.uuid, 'returned', 'x', ME), 'STEP_CHANGED');
  await W.moveParcel(h.uuid, 'in_transit', null, ME);
  await W.moveParcel(h.uuid, 'out_for_delivery', null, ME);
  await code(W.moveParcel(h.uuid, 'attempt_fail', '', ME), 'INVALID_INPUT');
  await W.moveParcel(h.uuid, 'attempt_fail', 'Khách hẹn lại', ME);
  await W.moveParcel(h.uuid, 'out_for_delivery', null, ME);
  await W.moveParcel(h.uuid, 'delivered', null, ME);
  assert.equal(await stepOf(o), 'done');
  const page = await W.trackPage(o.uuid);
  assert.equal(page.events.length, 6);
  assert.ok(page.events.some(e => e.note === 'Khách hẹn lại'));
  assert.ok(!JSON.stringify(page).includes('hoa@test.vn'));
  assert.equal((await W.codList()).length, 1);
  const r = await W.settleCod({ reference: 'DS01', orders: [o.uuid, o.uuid] }, ME);
  assert.deepEqual(r, { done: [o.order_number], failed: [] });
  assert.equal(
    (await q('SELECT payment_status FROM "order" WHERE order_id = $1', [o.order_id]))[0].payment_status,
    'cod_captured'
  );
  assert.equal((await W.settleCod({ reference: 'DS01', orders: [o.uuid] }, ME)).failed.length, 1);
});
test('a parcel that comes back returns to stock once', async () => {
  for (const [method, payment] of [
    ['cod', 'cod_pending'],
    ['momo', 'momo_captured']
  ]) {
    const o = await order({ method, payment });
    const before_ = await qty();
    const h = await toRoad(o);
    await W.moveParcel(h.uuid, 'out_for_delivery', null, ME);
    await W.moveParcel(h.uuid, 'attempt_fail', 'Khách từ chối', ME);
    const done = await Promise.allSettled([
      W.moveParcel(h.uuid, 'returned', null, ME),
      W.moveParcel(h.uuid, 'returned', null, ME)
    ]);
    assert.equal(done.filter(d => d.status === 'fulfilled').length, 1);
    assert.equal(await qty(), before_ + 2);
    assert.equal(await stepOf(o), 'returned');
    assert.equal(done.find(d => d.status === 'fulfilled').value.refund, method === 'momo');
  }
});
test('a return that fails half-way can be done again', async () => {
  for (const [method, payment] of [
    ['cod', 'cod_pending'],
    ['momo', 'momo_captured']
  ]) {
    const o = await order({ method, payment });
    const before_ = await qty();
    const h = await toRoad(o);
    await W.moveParcel(h.uuid, 'out_for_delivery', null, ME);
    await W.moveParcel(h.uuid, 'attempt_fail', 'Khách từ chối', ME);
    await q(`CREATE FUNCTION broken() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'broken'; END $$`);
    await q('CREATE TRIGGER broken BEFORE UPDATE ON product_inventory FOR EACH ROW EXECUTE FUNCTION broken()');
    await assert.rejects(W.moveParcel(h.uuid, 'returned', null, ME));
    await q('DROP FUNCTION broken CASCADE');
    assert.equal(await stepOf(o), 'sent');
    assert.equal(await qty(), before_);
    await W.moveParcel(h.uuid, 'returned', null, ME);
    assert.equal(await stepOf(o), 'returned');
    assert.equal(await qty(), before_ + 2);
    await code(W.moveParcel(h.uuid, 'returned', null, ME), 'STEP_CHANGED');
    assert.equal(await qty(), before_ + 2);
  }
});
test('canceling twice gives the stock back once, and never cancels an order that was just paid', async () => {
  const o = await order();
  const before_ = await qty();
  const two = await Promise.allSettled([cancelOrder(o.uuid, 'x'), cancelOrder(o.uuid, 'x')]);
  assert.equal(two.filter(r => r.status === 'fulfilled').length, 1);
  await assert.rejects(cancelOrder(o.uuid, 'x'));
  assert.equal(await qty(), before_ + 2);
  const p = await order({ method: 'momo', payment: 'pending' });
  const held = await qty();
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query(`UPDATE "order" SET payment_status = 'momo_captured' WHERE order_id = $1`, [p.order_id]);
  const canceling = assert.rejects(cancelOrder(p.uuid, 'x'), /has changed/);
  await new Promise(r => {
    setTimeout(r, 300);
  });
  await c.query('COMMIT');
  c.release();
  await canceling;
  const [now] = await q('SELECT payment_status FROM "order" WHERE order_id = $1', [p.order_id]);
  assert.equal(now.payment_status, 'momo_captured');
  assert.equal(await qty(), held);
});
test('unpaid orders wait, canceled orders leave the queue', async () => {
  const bank = await order({ method: 'bank_transfer', payment: 'bank_transfer_pending' });
  await code(next(bank, 'confirm'), 'ORDER_NOT_PAID_YET');
  const online = await order({ method: 'demo', payment: 'pending', placed: false });
  assert.equal(await stepOf(online), undefined);
  await q(`UPDATE "order" SET placed_at = now(), payment_status = 'demo_captured' WHERE order_id = $1`, [
    online.order_id
  ]);
  assert.equal(await stepOf(online), 'confirm');
  await W.act(bank.uuid, { do: 'cancel', reason: 'Khách đổi ý' }, ME);
  assert.equal(await stepOf(bank), 'canceled');
  await code(W.act(bank.uuid, { do: 'cancel', reason: 'x' }, ME), 'STEP_CHANGED');
});
test('stock changes are all or nothing and leave a trail', async () => {
  const was = await qty();
  await code(
    W.changeStock(
      {
        kind: 'receive',
        note: 'NCC A',
        lines: [
          { sku: 'AO-1', qty: 5 },
          { sku: 'NOPE', qty: 1 }
        ]
      },
      ME
    ),
    'SKU_NOT_FOUND'
  );
  assert.equal(await qty(), was);
  await W.changeStock({ kind: 'receive', note: 'NCC A', lines: [{ sku: 'ao-1', qty: 5, place: 'a-01' }] }, ME);
  await W.changeStock({ kind: 'count', note: 'Kiểm kê', lines: [{ sku: 'AO-1', qty: 3 }] }, ME);
  const [count, receive] = await W.moves();
  assert.deepEqual([count.label, count.delta, count.balance, count.by], ['Kiểm kho', 3 - was - 5, 3, ME]);
  assert.equal(receive.delta, 5);
  await q('UPDATE product_inventory SET qty = 9');
  assert.equal((await W.moves())[0].kind, 'other');
  assert.equal((await W.stock('A-01'))[0].place, 'A-01');
  assert.equal((await W.stock('%')).length, 0);
});
test('the parcel paper escapes text and says how much cash to take', async () => {
  const o = await order();
  await q(`UPDATE "order" SET shipping_note = '<b>gọi trước</b>' WHERE order_id = $1`, [o.order_id]);
  const { html } = await W.slip(o.uuid);
  assert.ok(html.includes('&lt;b&gt;') && html.includes('400.000'));
});
test('the practice gateway settles like a real one', async () => {
  assert.ok(LABELS.demo && usable('Orders', 1000).some(p => p.code === 'demo'));
  const O = await import('../dist/services/pay/orders.js');
  const o = await order({ method: 'demo', payment: 'pending', placed: false });
  const { url } = await O.payOrder(o.uuid, 'demo', null);
  const ref = url.split('/').pop();
  assert.equal((await Demo.demoBill(ref)).amount, 400000);
  await Demo.demoAnswer(ref, { paid: true });
  assert.equal((await O.paymentPage(o.uuid)).state, 'paid');
  assert.equal(await stepOf(o), 'confirm');
  await code(Demo.demoAnswer(ref, { paid: false }), 'ORDER_NOT_WAITING');
  await today();
});
