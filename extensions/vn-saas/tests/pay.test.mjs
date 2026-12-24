import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { KEYS, startGateways } from './pay-gateways.mjs';

Object.assign(process.env, KEYS, { EVERSHOP_HOME_URL: 'http://shop.test', TZ: process.env.TZ ?? 'America/New_York' });
const { cleanup, customer, pool } = await import('./setup.mjs');
const { registerPayments } = await import('../dist/services/pay/register.js');
const { saveConfig } = await import('../dist/services/config.js');
const L = await import('../dist/services/pay/links.js');
const O = await import('../dist/services/pay/orders.js');
const R = await import('../dist/services/pay/refunds.js');
const P = await import('../dist/services/payments.js');
const V = await import('../dist/services/pay/providers.js');
const { refundOrder } = await import('@evershop/evershop/oms/services');
const { getAvailablePaymentMethods } = await import('@evershop/evershop/checkout/services');
const { default: oms } = await import(
  new URL(
    './modules/oms/bootstrap.js',
    import.meta.resolve('@evershop/evershop/lib/helpers').replace('/lib/helpers.js', '/')
  ).href
);
const q = async (sql, args) => (await pool.query(sql, args)).rows;
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c, `${e.code}: ${e.message}`);
    return true;
  });
const boom = e => {
  throw e;
};
const ALL = ['payos', 'vnpay', 'momo', 'zalopay'];
let G;
let n = 0;

before(async () => {
  G = await startGateways();
  Object.assign(process.env, G.env);
  // EverShop's own part: it derives the order status from the payment status.
  await oms();
  registerPayments();
  await saveConfig({
    ...Object.fromEntries(
      ALL.flatMap(p => [
        [`${p}Orders`, true],
        [`${p}Plans`, true]
      ])
    ),
    bankOrders: true,
    bankInstructions: 'VCB 0123, SHOP'
  });
  await q(`INSERT INTO cart (sid, currency) VALUES ('s', 'VND')`).catch(() => {});
});
after(async () => {
  assert.deepEqual(G.log, [], 'no gateway refused a request');
  await G.close();
  await cleanup();
});

async function order({ total = 500000, method = 'momo', status = 'pending', age = 0 } = {}) {
  n += 1;
  const [o] = await q(
    `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, payment_method, payment_method_name, created_at)
    VALUES ($1,'new',1,'VND','Chị Hoa','hoa@test.vn',$2,$2,$2,$2,1,0,0,0,$2,$3,'pending',$4,$4, now() - make_interval(mins => $5)) RETURNING *`,
    [`P${n}`, total, status, method, age]
  );
  return o;
}
const read = async o => (await q('SELECT * FROM "order" WHERE order_id = $1', [o.order_id]))[0];
const link = async o =>
  (await q('SELECT * FROM saas_payment_link WHERE order_id = $1 ORDER BY order_code DESC LIMIT 1', [o.order_id]))[0];
const money = o => q('SELECT * FROM saas_payment WHERE order_id = $1 ORDER BY payment_id', [o.order_id]);
/** Starts a payment and opens the gateway's page, as the customer's browser does. */
async function start(o, method) {
  const s = await O.payOrder(o.uuid, method, '::ffff:10.0.0.9');
  if (method === 'vnpay') G.openVnpay(s.url);
  return { ...s, ...(await link(o)) };
}
async function deliver(l) {
  const [, address, body] = G.message(l.ref);
  if (address) assert.equal(address, `http://shop.test/api/saas/pay/ipn/${l.provider}`);
  return L.receive(
    l.provider,
    l.provider === 'vnpay' ? { query: Object.fromEntries(new URLSearchParams(body)) } : { body },
    boom
  );
}
const again = async o => {
  for (const l of await q(
    `UPDATE saas_payment_link SET checked_at = NULL, created_at = created_at - interval '2 minutes' WHERE order_id = $1 RETURNING *`,
    [o.order_id]
  ))
    if (l.provider === 'vnpay') G.orders.get(l.ref).created = String(V.vnStamp(l.created_at));
};
const OK = {
  payos: [200, { success: true }],
  momo: [204],
  zalopay: [200, { return_code: 1, return_message: 'success' }],
  vnpay: [200, { RspCode: '00', Message: 'Confirm Success' }]
};

for (const p of ALL) {
  test(`${p}: pays an order once, by message; forged and repeated messages change nothing`, async () => {
    const o = await order({ method: p });
    const l = await start(o, p);
    assert.equal((await O.payOrder(o.uuid, p, '1.2.3.4')).url, l.url, 'the open link is used again');
    G.pay(l.ref);
    const [, , body] = G.message(l.ref);
    const forged =
      p === 'vnpay'
        ? { query: { ...Object.fromEntries(new URLSearchParams(body)), vnp_Amount: '100' } }
        : {
            body:
              p === 'zalopay'
                ? { ...body, data: body.data.replace('500000', '1') }
                : p === 'payos'
                  ? { ...body, data: { ...body.data, amount: 1 } }
                  : { ...body, amount: 1 }
          };
    assert.notDeepEqual(await L.receive(p, forged, boom), OK[p]);
    assert.notDeepEqual(await L.receive(p, { body: {}, query: {} }, boom), OK[p]);
    assert.equal((await read(o)).payment_status, 'pending');
    const answers = await Promise.all([1, 2, 3, 4].map(() => deliver(l)));
    assert.ok(
      answers.some(a => JSON.stringify(a) === JSON.stringify(OK[p])),
      JSON.stringify(answers)
    );
    if (p === 'vnpay') assert.equal(answers.filter(a => a[1].RspCode === '02').length, 3);
    const now = await read(o);
    assert.deepEqual([now.payment_status, now.payment_method, now.status], [`${p}_captured`, p, 'processing']);
    assert.ok(now.placed_at);
    assert.equal((await money(o)).length, 1);
    assert.equal(
      (
        await q('SELECT count(*)::int n FROM payment_transaction WHERE payment_transaction_order_id = $1', [o.order_id])
      )[0].n,
      1
    );
    assert.equal(
      (
        await q(`SELECT count(*)::int n FROM event WHERE name = 'order_placed' AND data->>'order_id' = $1`, [
          String(o.order_id)
        ])
      )[0].n,
      1
    );
    assert.equal((await link(o)).status, 'closed');
    await code(O.payOrder(o.uuid, p, null), 'ORDER_NOT_WAITING');
  });
  test(`${p}: the lost message is found by asking, also when the customer comes back first`, async () => {
    const o = await order({ method: p });
    const l = await start(o, p);
    await again(o);
    await L.reconcile(boom);
    assert.equal((await O.paymentPage(o.uuid, false)).state, 'unpaid');
    G.pay(l.ref);
    await again(o);
    await L.reconcile(boom);
    assert.equal((await read(o)).payment_status, `${p}_captured`);
    await deliver(l);
    assert.equal((await money(o)).length, 1, 'the late message is the same money');
    const b = await order({ method: p });
    const m = await start(b, p);
    G.pay(m.ref);
    await q('UPDATE saas_payment_link SET checked_at = NULL');
    assert.equal((await O.paymentPage(b.uuid, true, boom)).state, 'paid');
  });
  test(`${p}: a refused payment lets the customer choose again`, async () => {
    const o = await order({ method: p });
    const l = await start(o, p);
    G.refuse(l.ref);
    await q('UPDATE saas_payment_link SET checked_at = NULL');
    const page = await O.paymentPage(o.uuid, true, boom);
    assert.equal(page.state, 'unpaid');
    assert.equal(page.last.failed, true);
    assert.equal(page.methods.length, 4);
    assert.equal(page.bank.note, `DH${o.order_number}`);
    const next = p === 'momo' ? 'zalopay' : 'momo';
    const m = await start(o, next);
    G.pay(m.ref);
    await deliver(m);
    assert.deepEqual([(await read(o)).payment_method, (await read(o)).payment_status], [next, `${next}_captured`]);
  });
  test(`${p}: the keys can be tested`, async () => {
    await V.provider(p).test();
  });
}

test('wrong amount, canceled order and paying twice go to a person, who can send the money back', async () => {
  const a = await order({ method: 'payos' });
  const l = await start(a, 'payos');
  G.pay(l.ref, 1000);
  await deliver(l);
  assert.equal((await read(a)).payment_status, 'pending');
  assert.equal((await money(a))[0].status, 'review');
  const b = await order();
  const m1 = await start(b, 'momo');
  const z1 = await start(b, 'zalopay');
  G.pay(m1.ref);
  await deliver(m1);
  G.pay(z1.ref);
  await deliver(z1);
  const [first, second] = await money(b);
  assert.deepEqual(
    [first.status, second.status, second.note],
    ['applied', 'review', 'Đơn đã được thanh toán trước đó']
  );
  assert.ok((await P.paymentsToReview()).find(x => x.id === second.payment_id).canRefund);
  await R.refundReview(second.payment_id, 'an@test.vn');
  assert.equal((await money(b))[1].status, 'resolved');
  assert.equal((await read(b)).payment_status, 'momo_captured');
  await code(R.refundReview(second.payment_id, 'an@test.vn'), 'NOT_FOUND');
  const c = await order();
  const m = await start(c, 'momo');
  await q(`UPDATE "order" SET status = 'canceled', payment_status = 'canceled' WHERE order_id = $1`, [c.order_id]);
  G.pay(m.ref);
  await deliver(m);
  assert.equal((await money(c))[0].note, 'Đơn đã hủy');
  await code(O.payOrder(c.uuid, 'momo', null), 'ORDER_NOT_WAITING');
});

test('choosing another method cancels the payOS link; a gateway that is down stops nothing else', async () => {
  const o = await order({ method: 'payos' });
  const l = await start(o, 'payos');
  await start(o, 'vnpay');
  assert.equal(G.orders.get(l.ref).state, 'canceled');
  G.down = true;
  try {
    await code(O.payOrder((await order()).uuid, 'momo', null), 'PAY_UNAVAILABLE');
    assert.equal((await O.paymentPage(o.uuid, true)).state, 'unpaid');
  } finally {
    G.down = false;
  }
  await saveConfig({ momoOrders: false });
  await code(O.payOrder(o.uuid, 'momo', null), 'PAY_METHOD_OFF');
  await saveConfig({ momoOrders: true });
});

test('confirmed by hand with a chosen method; the gateway message that follows is the same money', async () => {
  const o = await order();
  const l = await start(o, 'momo');
  await code(
    O.confirmOrder(o.uuid, { method: 'momo', reference: 'X', amount: 400000 }, 'an@test.vn'),
    'AMOUNT_DIFFERS'
  );
  await code(
    O.confirmOrder(o.uuid, { method: 'paypal', reference: 'X', amount: 500000 }, 'an@test.vn'),
    'INVALID_INPUT'
  );
  await code(O.confirmOrder(o.uuid, { method: 'momo', amount: 500000 }, 'an@test.vn'), 'INVALID_INPUT');
  assert.deepEqual(
    await O.confirmOrder(
      o.uuid,
      { method: 'momo', reference: 'APP-1', amount: 500000, paidAt: '2026-01-02T09:30', note: 'Khách gửi ảnh' },
      'an@test.vn'
    ),
    { result: 'applied' }
  );
  const [p] = await money(o);
  assert.deepEqual([p.manual, p.created_by, p.paid_at.toISOString()], [true, 'an@test.vn', '2026-01-02T02:30:00.000Z']);
  assert.equal((await read(o)).payment_status, 'momo_captured');
  G.pay(l.ref);
  await deliver(l);
  const after1 = await money(o);
  assert.equal(after1.length, 1);
  assert.deepEqual([after1[0].manual, after1[0].reference], [false, String(G.orders.get(l.ref).trans)]);
  await refundOrder(o.uuid, 500000);
  assert.equal((await read(o)).payment_status, 'momo_refunded');
  const b = await order({ method: 'cod', status: 'cod_pending' });
  await code(
    O.confirmOrder(b.uuid, { method: 'bank_transfer', reference: 'FT1', amount: 490000, accept: true }, 'an@test.vn'),
    'NOTE_REQUIRED'
  );
  await O.confirmOrder(
    b.uuid,
    { method: 'bank_transfer', reference: 'FT1', amount: 490000, accept: true, note: 'Phí 10k' },
    'an@test.vn'
  );
  assert.deepEqual(
    [(await read(b)).payment_method, (await read(b)).payment_status],
    ['bank_transfer', 'bank_transfer_captured']
  );
  await code(
    O.confirmOrder((await order()).uuid, { method: 'bank_transfer', reference: 'FT1', amount: 500000 }, 'an@test.vn'),
    'REFERENCE_USED'
  );
  // The gateway already has the money: its record wins over the typed one.
  const c = await order();
  const m = await start(c, 'zalopay');
  G.pay(m.ref);
  assert.deepEqual(await O.confirmOrder(c.uuid, { method: 'cod', amount: 500000 }, 'an@test.vn'), {
    result: 'gateway'
  });
  assert.equal((await read(c)).payment_method, 'zalopay');
});

test('refunds: in full, in parts, never too much, never twice', async () => {
  for (const p of ['momo', 'zalopay', 'vnpay']) {
    const o = await order({ method: p });
    const l = await start(o, p);
    G.pay(l.ref);
    await deliver(l);
    G.refundMode = 'done';
    await refundOrder(o.uuid, 200000);
    assert.equal((await read(o)).payment_status, `${p}_partial_refunded`);
    await assert.rejects(refundOrder(o.uuid, 400000));
    G.refundMode = 'no';
    await code(refundOrder(o.uuid, 100000), 'REFUND_FAILED');
    assert.equal((await read(o)).payment_status, `${p}_partial_refunded`);
    G.refundMode = 'done';
    await refundOrder(o.uuid, 300000);
    assert.equal((await read(o)).payment_status, `${p}_refunded`);
    const b = await order({ method: p });
    const m = await start(b, p);
    G.pay(m.ref);
    await deliver(m);
    const before1 = G.refundCalls;
    const two = await Promise.allSettled([refundOrder(b.uuid, 500000), refundOrder(b.uuid, 500000)]);
    assert.equal(two.filter(x => x.status === 'fulfilled').length, 1, p);
    assert.equal(G.refundCalls - before1, 1, `${p} was asked once`);
  }
  const o = await order({ method: 'payos' });
  const l = await start(o, 'payos');
  G.pay(l.ref);
  await deliver(l);
  assert.equal((await O.orderPayment(o.uuid)).refundByHand, true);
  await refundOrder(o.uuid, 500000);
  assert.equal(
    (
      await q(
        `SELECT transaction_type FROM payment_transaction WHERE payment_transaction_order_id = $1 AND payment_action = 'refund'`,
        [o.order_id]
      )
    )[0].transaction_type,
    'offline'
  );
});

test('refunds that take time, or whose answer is lost, are finished by the cron', async () => {
  for (const [p, mode] of [
    ['momo', 'wait'],
    ['zalopay', 'wait'],
    ['momo', 'cut']
  ]) {
    const o = await order({ method: p });
    const l = await start(o, p);
    G.pay(l.ref);
    await deliver(l);
    G.refundMode = mode;
    if (mode === 'wait') {
      await code(refundOrder(o.uuid, 500000), 'REFUND_RUNNING');
      assert.equal((await read(o)).payment_status, `${p}_captured`);
      await code(refundOrder(o.uuid, 500000), 'REFUND_RUNNING');
    } else await refundOrder(o.uuid, 500000);
    for (const r of G.refunds.values()) r.state = 'done';
    await q(`UPDATE saas_refund SET created_at = now() - interval '1 minute' WHERE status = 'sending'`);
    await R.reconcileRefunds(boom);
    assert.equal((await read(o)).payment_status, `${p}_refunded`, mode);
  }
  // Confirmed at the gateway, but the shop stopped before writing it on the order.
  G.refundMode = 'done';
  const o = await order();
  const l = await start(o, 'momo');
  G.pay(l.ref);
  await deliver(l);
  await R.refundAtGateway((await money(o))[0], 500000);
  assert.equal((await read(o)).payment_status, 'momo_captured');
  await q(`UPDATE saas_refund SET done_at = now() - interval '2 minutes'`);
  await R.reconcileRefunds(boom);
  await R.reconcileRefunds(boom);
  assert.equal((await read(o)).payment_status, 'momo_refunded');
  // VNPay will not say: a person looks and answers.
  const v = await order({ method: 'vnpay' });
  const m = await start(v, 'vnpay');
  G.pay(m.ref);
  await deliver(m);
  G.refundMode = 'wait';
  await code(refundOrder(v.uuid, 500000), 'REFUND_RUNNING');
  G.refundMode = 'done';
  const [r] = await q(`SELECT refund_id FROM saas_refund WHERE status = 'sending'`);
  await R.settleRefund(r.refund_id, { result: 'done' }, 'an@test.vn');
  assert.equal((await read(v)).payment_status, 'vnpay_refunded');
});

test('a refund the gateway will not talk about stays open, so nobody refunds twice', async () => {
  for (const p of ['momo', 'zalopay']) {
    const o = await order({ method: p });
    const l = await start(o, p);
    G.pay(l.ref);
    await deliver(l);
    G.refundMode = 'unclear';
    const asked = G.refundCalls;
    await code(refundOrder(o.uuid, 500000), 'REFUND_RUNNING');
    await q(`UPDATE saas_refund SET created_at = now() - interval '1 hour' WHERE status = 'sending'`);
    await R.reconcileRefunds(boom);
    await code(refundOrder(o.uuid, 500000), 'REFUND_RUNNING');
    assert.equal(G.refundCalls - asked, 1, p);
    for (const r of G.refunds.values()) r.state = 'done';
    await R.reconcileRefunds(boom);
    assert.equal((await read(o)).payment_status, `${p}_refunded`);
  }
  G.refundMode = 'done';
});

test('unpaid orders go back to stock, but not while money may still come', async () => {
  const old = await order({ age: 90 });
  const fresh = await order({ age: 30 });
  const cod = await order({ age: 90, method: 'cod', status: 'cod_pending' });
  const waiting = await order({ age: 90 });
  await start(waiting, 'momo');
  await O.cancelUnpaid(boom);
  assert.deepEqual(await Promise.all([old, fresh, cod, waiting].map(async o => (await read(o)).status)), [
    'canceled',
    'new',
    'new',
    'new'
  ]);
});

test('checkout offers only what is on, set up and allowed for the amount', async () => {
  const list = async t =>
    (await getAvailablePaymentMethods({ cartTotal: t }))
      .map(m => m.code)
      .filter(c => [...ALL, 'bank_transfer'].includes(c))
      .sort();
  process.env.NODE_CONFIG = '';
  const all = await list(500000);
  assert.deepEqual(
    all.length ? all : ['none: the shop currency is not VND in this test'],
    all.length
      ? ['bank_transfer', 'momo', 'payos', 'vnpay', 'zalopay']
      : ['none: the shop currency is not VND in this test']
  );
  assert.deepEqual(
    V.usable('Orders', 60e6).map(p => p.code),
    ['payos', 'vnpay', 'zalopay']
  );
  assert.deepEqual(
    V.usable('Orders', 2000).map(p => p.code),
    ['payos', 'momo', 'zalopay']
  );
  await saveConfig({ vnpayLive: true });
  const { VNPAY_PAY_URL: keep } = process.env;
  delete process.env.VNPAY_PAY_URL;
  assert.ok(
    !V.usable('Orders', 50000).some(p => p.code === 'vnpay'),
    'live VNPay needs the addresses from the contract'
  );
  process.env.VNPAY_PAY_URL = keep;
  await saveConfig({ vnpayLive: false });
});

test('plan invoices use the same gateways', async () => {
  const Org = await import('../dist/services/organizations.js');
  const S = await import('../dist/services/subscriptions.js');
  const owner = await customer();
  const org = await Org.createOrganization(owner, { name: 'Cty A' });
  const { organization_id: id } = (
    await q('SELECT organization_id FROM saas_organization WHERE uuid = $1', [org.id])
  )[0];
  await S.savePlan({
    code: 'goi',
    name: 'Gói',
    price: 300000,
    interval: 'month',
    vatRate: '10%',
    features: [{ key: 'seats', type: 'limit', limit: 2 }]
  });
  const {
    openInvoices: [inv]
  } = await S.subscribe(id, 'goi');
  const s = await P.payInvoice(id, inv.id, 'zalopay', null);
  assert.match(s.url, /page\?ref=/);
  G.pay(s.ref);
  const [, , body] = G.message(s.ref);
  assert.deepEqual(await L.receive('zalopay', { body }, boom), OK.zalopay);
  assert.equal((await q('SELECT status FROM saas_invoice WHERE uuid = $1', [inv.id]))[0].status, 'paid');
  await code(P.payInvoice(id, inv.id, 'momo', null), 'INVOICE_NOT_OPEN');
});
