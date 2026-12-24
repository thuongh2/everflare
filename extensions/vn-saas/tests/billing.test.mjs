import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanup, customer, fakeServer, pool } from './setup.mjs';

const S = await import('../dist/services/subscriptions.js');
const O = await import('../dist/services/organizations.js');
const E = await import('../dist/services/entitlements.js');
const P = await import('../dist/services/payments.js');
const X = await import('../dist/services/einvoice.js');
const { addMonths, nextPeriodEnd } = await import('../dist/lib/core.js');

const T0 = new Date('2027-01-31T03:00:00Z');
const day = n => new Date(+T0 + n * 86400e3);
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c);
    return true;
  });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
let ref = 0;

async function newOrg(extra = {}) {
  const owner = await customer();
  const org = await O.createOrganization(owner, { name: `Org ${owner.customer_id}`, ...extra });
  const [row] = await q("SELECT *, 'owner' AS role FROM saas_organization WHERE uuid = $1", [org.id]);
  return { owner, org: row, id: row.organization_id };
}
async function pay(orgId, at, kind) {
  const [i] = await q(
    `SELECT * FROM saas_invoice WHERE organization_id = $1 AND status = 'open' ${kind ? `AND kind = '${kind}'` : ''} ORDER BY invoice_id LIMIT 1`,
    [orgId]
  );
  assert.ok(i, 'an open invoice');
  assert.equal(
    await P.applyPayment(
      { invoiceId: i.invoice_id, provider: 'test', reference: `r${++ref}`, amount: Number(i.total) },
      at
    ),
    'applied'
  );
  return i;
}
const status = async id => (await S.summary(pool, id)).subscription;
const use = (id, quantity, key, at, feature = 'api_calls') =>
  E.recordUsage(id, { feature, quantity, idempotencyKey: key }, at);

before(async () => {
  const f = (limit, overageUnitPrice) => [
    { key: 'api_calls', type: 'metered', limit, overageUnitPrice },
    { key: 'seats', type: 'limit', limit: 2 },
    { key: 'export', type: 'boolean' }
  ];
  const plan = (code, price, extra = {}, features = f(100, 50)) =>
    S.savePlan({ code, name: code, price, interval: 'month', vatRate: '10%', features, ...extra });
  await plan('basic', 300000);
  await plan('pro', 900000);
  await plan('hard', 100000, {}, f(100, null));
  await plan('trial', 200000, { trialDays: 14 });
  await plan('free', 0);
  await plan('yearly', 3000000, { interval: 'year' });
});
after(cleanup);

test('month ends do not drift', () => {
  const d = s => new Date(`${s}T03:00:00Z`);
  assert.deepEqual(addMonths(d('2027-01-31'), 1), d('2027-02-28'));
  assert.deepEqual(nextPeriodEnd(d('2027-01-31'), d('2027-02-28'), 'month'), d('2027-03-31'));
  assert.deepEqual(addMonths(d('2028-02-29'), 12), d('2029-02-28'));
  // 20:00 UTC on the 31st is already the 1st in Vietnam
  assert.deepEqual(addMonths(new Date('2027-01-31T20:00:00Z'), 1), new Date('2027-02-28T20:00:00Z'));
});

test('first payment starts access, renewal keeps it, VAT is added', async () => {
  const { id } = await newOrg();
  let s = await S.subscribe(id, 'basic', T0);
  assert.equal(s.subscription.status, 'incomplete');
  assert.equal(s.openInvoices[0].total, 330000);
  assert.equal((await E.entitlements(id, T0)).access, false);
  await pay(id, day(1));
  assert.equal((await status(id)).status, 'active');
  assert.equal((await E.entitlements(id, day(1))).features.export.type, 'boolean');
  const end = (await status(id)).periodEnd;
  const at = n => new Date(+end + n * 86400e3);
  await S.advanceAll(at(-8));
  assert.equal((await S.summary(pool, id)).openInvoices.length, 0);
  await Promise.all([S.advanceAll(at(-6)), S.advanceAll(at(-6)), S.advanceAll(at(-6))]);
  assert.equal((await S.summary(pool, id)).openInvoices.length, 1, 'one renewal, even with three workers');
  await pay(id, at(-5));
  assert.deepEqual((await status(id)).periodEnd, end, 'paying early does not shorten the period');
  await S.advanceAll(at(0));
  s = await status(id);
  assert.equal(s.status, 'active');
  assert.deepEqual(s.periodStart, end);
});

test('unpaid renewal: grace period, then access ends; late money goes to review', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'basic', T0);
  await pay(id, T0);
  const end = (await status(id)).periodEnd;
  const at = n => new Date(+end + n * 86400e3);
  await S.advanceAll(at(-3));
  await S.advanceAll(at(1));
  assert.equal((await status(id)).status, 'past_due');
  assert.equal((await E.entitlements(id, at(1))).access, true);
  const [inv] = await q(`SELECT invoice_id, total FROM saas_invoice WHERE organization_id = $1 AND status = 'open'`, [
    id
  ]);
  assert.equal((await E.entitlements(id, at(8))).access, false, 'ends without waiting for cron');
  assert.equal((await status(id)).endReason, 'non_payment');
  assert.equal(
    await P.applyPayment(
      { invoiceId: inv.invoice_id, provider: 'test', reference: `r${++ref}`, amount: Number(inv.total) },
      at(9)
    ),
    'review'
  );
  assert.equal((await status(id)).status, 'canceled');
});

test('paying in the grace period restores the subscription', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'basic', T0);
  await pay(id, T0);
  const end = (await status(id)).periodEnd;
  await S.advanceAll(new Date(+end + 3 * 86400e3));
  await pay(id, new Date(+end + 4 * 86400e3));
  const s = await status(id);
  assert.equal(s.status, 'active');
  assert.deepEqual(s.periodStart, end);
});

test('one trial per organization, trial cancellation, no charge', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'trial', T0);
  assert.equal((await status(id)).status, 'trialing');
  await use(id, 100, 't1', day(1));
  await code(use(id, 1, 't2', day(1)), 'QUOTA_EXCEEDED');
  await S.cancelSubscription(id, day(2));
  await S.advanceAll(day(14));
  assert.equal((await status(id)).status, 'canceled');
  assert.equal((await S.listInvoices(id)).filter(i => i.status !== 'void').length, 0);
  assert.equal((await S.subscribe(id, 'trial', day(15))).subscription.status, 'incomplete');
});

test('paying during the trial starts the plan now and keeps the days left', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'trial', T0);
  const trialEnd = (await status(id)).periodEnd;
  await S.payEarly(id, day(3));
  assert.equal((await S.payEarly(id, day(3))).openInvoices.length, 1); // asked twice, one invoice
  assert.equal((await status(id)).status, 'trialing');
  await pay(id, day(3));
  let s = await status(id);
  assert.equal(s.status, 'active');
  assert.deepEqual([s.periodStart, s.periodEnd], [day(3), addMonths(trialEnd, 1)]);
  await code(S.payEarly(id, day(4)), 'NOT_IN_TRIAL');
  // An upgrade is possible at once, and costs no more than the difference.
  const up = await S.changePlan(id, 'pro', day(4));
  assert.ok(up.openInvoices[0].subtotal <= 700000 && up.openInvoices[0].subtotal > 600000);
  await S.cancelSubscription(id, day(5));
  await S.advanceAll(addMonths(trialEnd, 1));
  s = await status(id);
  assert.deepEqual([s.status, s.endReason], ['canceled', 'requested']);
  assert.equal((await S.listInvoices(id)).filter(i => i.status === 'paid').length, 1);
});

test('overage is billed after the period and debt blocks a new subscription', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'basic', T0);
  await pay(id, T0);
  assert.equal((await use(id, 160, 'k1', day(2))).overage, 60);
  const end = (await status(id)).periodEnd;
  await S.cancelSubscription(id, day(3));
  assert.equal((await E.entitlements(id, day(4))).access, true);
  await S.advanceAll(end);
  const [usage] = (await S.summary(pool, id)).openInvoices;
  assert.equal(usage.kind, 'usage');
  assert.equal(usage.subtotal, 3000);
  assert.equal(usage.total, 3300);
  await code(S.subscribe(id, 'basic', end), 'OUTSTANDING_INVOICE');
  await pay(id, end);
  await S.subscribe(id, 'basic', end);
});

test('usage: safe retries, hard limit under load, resets each period', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'hard', T0);
  await pay(id, T0);
  await use(id, 10, 'same', day(1));
  assert.equal((await use(id, 10, 'same', day(1))).duplicate, true);
  await code(use(id, 11, 'same', day(1)), 'IDEMPOTENCY_KEY_REUSED');
  const results = await Promise.allSettled(Array.from({ length: 15 }, (_, i) => use(id, 10, `p${i}`, day(1))));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 9);
  assert.equal((await E.entitlements(id, day(1))).features.api_calls.used, 100);
  await code(use(id, 1, 'x', day(1), 'export'), 'FEATURE_NOT_IN_PLAN');
  const end = (await status(id)).periodEnd;
  await S.advanceAll(new Date(+end - 86400e3));
  await pay(id, new Date(+end - 86400e3));
  assert.equal((await use(id, 5, 'new', end)).used, 5);
});

test('upgrade is prorated and starts when paid; downgrade waits for the next period', async () => {
  const { id } = await newOrg();
  await S.subscribe(id, 'basic', T0);
  await pay(id, T0);
  const { periodStart, periodEnd } = await status(id);
  const half = new Date((+periodStart + +periodEnd) / 2);
  const s = await S.changePlan(id, 'pro', half);
  assert.equal(s.subscription.plan, 'basic');
  assert.equal(s.openInvoices[0].subtotal, 300000);
  await pay(id, half, 'upgrade');
  assert.equal((await status(id)).plan, 'pro');
  assert.equal((await S.changePlan(id, 'basic', half)).subscription.pendingPlan, 'basic');
  await S.advanceAll(new Date(+periodEnd - 86400e3));
  assert.equal((await S.summary(pool, id)).openInvoices[0].subtotal, 300000);
  await pay(id, new Date(+periodEnd - 86400e3));
  await code(S.changePlan(id, 'yearly', new Date(+periodEnd - 3600e3)), 'NEXT_PERIOD_PAID');
  await S.advanceAll(periodEnd);
  assert.equal((await status(id)).plan, 'basic');
});

test('no renewal at the old price while an upgrade waits for its money', async () => {
  for (const paid of [true, false]) {
    const { id } = await newOrg();
    await S.subscribe(id, 'basic', T0);
    await pay(id, T0);
    const { periodEnd } = await status(id);
    const late = new Date(+periodEnd - 3 * 86400e3);
    await S.advanceAll(late); // the renewal at the old price is already there
    await S.changePlan(id, 'pro', late);
    await S.advanceAll(new Date(+late + 3600e3));
    const kinds = async () => (await S.summary(pool, id)).openInvoices.map(i => [i.kind, i.subtotal]);
    assert.deepEqual(
      (await kinds()).map(k => k[0]),
      ['upgrade']
    );
    if (paid) {
      await pay(id, late, 'upgrade');
      assert.deepEqual(await kinds(), [['period', 900000]]);
    } else {
      await S.advanceAll(periodEnd);
      assert.deepEqual(await kinds(), [['period', 300000]]);
      assert.equal((await status(id)).plan, 'basic');
    }
  }
});

test('free plan needs no payment and can be upgraded', async () => {
  const { id } = await newOrg();
  assert.equal((await S.subscribe(id, 'free', T0)).subscription.status, 'active');
  const end = (await status(id)).periodEnd;
  await S.advanceAll(end);
  assert.equal((await status(id)).status, 'active');
  assert.equal((await S.changePlan(id, 'basic', end)).openInvoices[0].kind, 'upgrade');
  assert.equal(
    (
      await q(
        'SELECT count(*)::int n FROM saas_einvoice e JOIN saas_invoice i USING (invoice_id) WHERE organization_id = $1',
        [id]
      )
    )[0].n,
    0
  );
});

test('organizations are isolated; seats and owners are protected', async () => {
  const a = await newOrg();
  const outsider = await customer();
  const request = (who, org, extra = {}) => ({ getCurrentCustomer: () => who, params: { org }, get: () => extra.key });
  await code(O.requireMember(request(outsider, a.org.uuid)), 'NOT_FOUND');
  await code(O.requireMember(request(null, a.org.uuid)), 'LOGIN_REQUIRED');
  await code(O.inviteMember(a.org, { email: outsider.email, role: 'member' }), 'SEAT_LIMIT_REACHED');
  await S.subscribe(a.id, 'free');
  const invite = await O.inviteMember(a.org, { email: outsider.email, role: 'member' });
  await code(O.inviteMember(a.org, { email: 'third@test.vn', role: 'member' }), 'SEAT_LIMIT_REACHED');
  await code(O.acceptInvite(await customer(), invite.token), 'INVITE_FOR_ANOTHER_EMAIL');
  const twice = await Promise.allSettled([
    O.acceptInvite(outsider, invite.token),
    O.acceptInvite(outsider, invite.token)
  ]);
  assert.equal(twice.filter(r => r.status === 'fulfilled').length, 1);
  await code(O.requireMember(request(outsider, a.org.uuid), ['owner', 'admin']), 'ROLE_NOT_ALLOWED');
  await code(O.setMember({ ...a.org, role: 'member' }, outsider, a.owner.uuid, null), 'ROLE_NOT_ALLOWED');
  await code(O.setMember(a.org, a.owner, a.owner.uuid, null), 'LAST_OWNER');
  const { id, key } = await O.createApiKey(a.org, 'server');
  assert.equal(await O.requireApiKey({ get: () => key }), a.id);
  await O.revokeApiKey(a.org, id);
  await code(O.requireApiKey({ get: () => key }), 'API_KEY_INVALID');
});

test('Xinvoice: nothing is sent before a person issues it; clicks at once send once; unclear answers are never resent', async () => {
  await pool.query('DELETE FROM saas_einvoice');
  let mode = 'ok';
  const created = [];
  const remote = new Map();
  const fake = await fakeServer((url, method, raw) => {
    if (url === '/oauth/token') return [200, { access_token: 't', expires_in: 900 }];
    if (url.endsWith('/draft')) {
      const b = JSON.parse(raw);
      created.push(b);
      if (mode === 'cut') return null;
      if (mode === 'reject') return [400, { code: 'VALIDATION_ERROR', fields: [] }];
      if (mode === 'busy') return [503, { code: 'TAX_AUTHORITY_UNAVAILABLE' }];
      remote.set(`x${created.length}`, { id: `x${created.length}`, status: 'draft' });
      return [201, { code: 'SUCCEED', data: remote.get(`x${created.length}`) }];
    }
    const r = remote.get(
      url
        .split('/')
        .filter(p => p !== 'issue')
        .pop()
    );
    if (url.endsWith('/issue')) r.status = 'processing';
    return [200, { code: 'SUCCEED', data: r }];
  });
  process.env.XINVOICE_URL = fake.url;
  const paid = async extra => {
    const o = await newOrg(extra);
    await S.subscribe(o.id, 'basic');
    await pay(o.id, new Date());
    return o;
  };
  const state = async o =>
    (
      await q('SELECT e.* FROM saas_einvoice e JOIN saas_invoice i USING (invoice_id) WHERE organization_id = $1', [
        o.id
      ])
    )[0];
  const issue = async (o, extra) => {
    const { einvoice_id: id } = await state(o);
    const d = await X.getEinvoice(id);
    return X.issueEinvoice(id, { buyer: d.buyer, lines: d.lines, ...extra }, 'kt@shop.vn');
  };

  const a = await paid({ taxCode: '0316794479', legalName: 'Công ty A', invoiceEmail: 'kt@a.vn' });
  await X.processEinvoices();
  assert.equal(created.length, 0, 'a draft waits for review');
  assert.equal((await state(a)).status, 'draft');
  const clicks = await Promise.allSettled([issue(a), issue(a), issue(a)]);
  assert.equal(clicks.filter(c => c.status === 'fulfilled').length, 1);
  await X.processEinvoices();
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].buyerInfo, { companyName: 'Công ty A', taxCode: '0316794479', email: 'kt@a.vn' });
  assert.deepEqual(
    [created[0].items[0].quantity, created[0].items[0].unitPrice, created[0].items[0].taxRate],
    ['1', '300000', '10%']
  );
  const row = await state(a);
  assert.deepEqual([row.status, row.approved_by], ['processing', 'kt@shop.vn']);
  Object.assign(remote.get(row.provider_id), { status: 'valid', invoiceNumber: '7', taxAuthorityCode: 'M1' });
  await pool.query('UPDATE saas_einvoice SET next_attempt_at = now()');
  await X.processEinvoices();
  assert.equal((await state(a)).tax_authority_code, 'M1');
  await code(X.saveEinvoice(row.einvoice_id, { buyer: {}, lines: [{ name: 'x', unit: 'y' }] }), 'EINVOICE_LOCKED');

  mode = 'cut';
  const b = await paid();
  await issue(b);
  await X.processEinvoices();
  assert.equal((await state(b)).status, 'needs_review');
  assert.equal(created.length, 2);
  await code(issue(b), 'CHECK_XINVOICE');
  mode = 'reject';
  const c = await paid();
  await issue(c);
  assert.equal((await state(c)).status, 'error');
  mode = 'ok';
  await issue(c);
  assert.equal((await state(c)).status, 'processing', 'corrected and issued again');
  mode = 'busy';
  const d = await paid();
  await issue(d);
  assert.equal((await state(d)).status, 'pending');
  await fake.close();
});

test('Product orders: paid once -> one draft; VAT inside the price adds up; refunded orders are not issued', async () => {
  const order = async (n, status, items, ship = 0, extra = {}) => {
    const total = items.reduce((t, i) => t + i.total, 0) + ship;
    const [o] = await q(
      `INSERT INTO "order" (order_number, status, cart_id, currency, customer_email, customer_full_name, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax,
      total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, shipping_fee_excl_tax, shipping_fee_incl_tax, grand_total, payment_status, shipment_status)
      VALUES ($1,'new',1,$2,'mua@x.vn','Nguyễn Mua',$3,$3,$3,$3,1,0,0,0,$4,$4,$5,$6,'pending') RETURNING *`,
      [n, extra.currency ?? 'VND', total - ship, ship, total, status]
    );
    for (const i of items)
      await q(
        `INSERT INTO order_item (order_item_order_id, product_id, product_sku, product_name, product_price, product_price_incl_tax, qty, final_price, final_price_incl_tax, tax_percent, tax_amount,
      tax_amount_before_discount, discount_amount, line_total, line_total_incl_tax, line_total_with_discount, line_total_with_discount_incl_tax, variant_options)
      VALUES ($1,1,'S',$2,$3,$3,$4,$3,$3,$5,0,0,0,$3,$3,$3,$3,$6)`,
        [o.order_id, i.name, i.total, i.qty, i.tax ?? 0, JSON.stringify([{ option_text: 'Đỏ' }, { option_text: '40' }])]
      );
    return o;
  };
  const paidHook = async (o, status) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await X.draftForOrder(c, o.order_id);
      await c.query('UPDATE "order" SET payment_status = $2 WHERE order_id = $1', [o.order_id, status]);
      await c.query('COMMIT');
    } finally {
      c.release();
    }
  };
  assert.deepEqual(
    ['paid', 'cod_captured', 'stripe_captured', 'cod_pending', 'cod_refunded', 'cod_partial_refunded', 'canceled'].map(
      X.orderIsPaid
    ),
    [true, true, true, false, false, false, false]
  );

  const o = await order('20001', 'cod_pending', [{ name: 'Bật Cao', qty: 2, total: 3180000 }], 30000);
  await paidHook(o, 'cod_captured');
  await paidHook(o, 'cod_captured');
  const mine = (await X.listEinvoices()).filter(e => e.orderNumber === '20001');
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0].status, mine[0].total, mine[0].buyer], ['draft', 3210000, 'Nguyễn Mua']);
  let d = await X.getEinvoice(mine[0].id);
  assert.deepEqual(
    d.lines.map(l => [l.name, l.quantity, l.vatRate]),
    [
      ['Bật Cao - Đỏ, 40', 2, ''],
      ['Phí giao hàng', 1, '']
    ]
  );
  await code(X.issueEinvoice(d.id, { buyer: d.buyer, lines: d.lines }, 'a'), 'VAT_REQUIRED');
  await code(X.saveEinvoice(d.id, { buyer: { ...d.buyer, taxCode: '12' }, lines: d.lines }), 'BAD_TAX_CODE');
  d = await X.saveEinvoice(d.id, {
    buyer: { ...d.buyer, taxCode: '0316794479', companyName: 'Công ty B' },
    lines: d.lines.map(l => ({ ...l, vatRate: '8%', quantity: 99, net: 1 }))
  });
  assert.equal(d.total, 3210000, 'quantities and amounts cannot be changed from the browser');
  assert.equal(d.net + d.vat, d.total);
  assert.deepEqual(d.lines[0], {
    name: 'Bật Cao - Đỏ, 40',
    unit: 'cái',
    quantity: 2,
    vatRate: '8%',
    net: 2944444,
    vat: 235556,
    total: 3180000
  });

  await q(`UPDATE "order" SET payment_status = 'cod_refunded' WHERE order_id = $1`, [o.order_id]);
  await code(X.issueEinvoice(d.id, { buyer: d.buyer, lines: d.lines }, 'a'), 'ORDER_NOT_PAID');
  await X.skipEinvoice(d.id);
  assert.equal((await X.getEinvoice(d.id)).status, 'skipped');

  const usd = await order('20002', 'paid', [{ name: 'x', qty: 1, total: 10 }], 0, { currency: 'USD' });
  await paidHook(usd, 'paid');
  assert.equal(
    (await X.listEinvoices()).some(e => e.orderNumber === '20002'),
    false
  );
  await order('20003', 'cod_pending', [{ name: 'x', qty: 1, total: 1000 }]);
  await code(X.draftForOrderNumber({ orderNumber: '20003' }), 'ORDER_NOT_PAID');
  const taxed = await order('20004', 'paid', [{ name: 'x', qty: 1, total: 110000, tax: 10 }]);
  await X.draftForOrderNumber({ orderNumber: '#20004' });
  await code(X.draftForOrderNumber({ orderNumber: '20004' }), 'EINVOICE_EXISTS');
  const t = await X.getEinvoice(
    (await q('SELECT einvoice_id FROM saas_einvoice WHERE order_id = $1', [taxed.order_id]))[0].einvoice_id
  );
  assert.deepEqual([t.lines[0].vatRate, t.net, t.vat], ['10%', 100000, 10000]);
});

test('Dashboard: Vietnamese calendar days, canceled orders left out, only real work listed', async () => {
  const { today } = await import('../dist/services/today.js');
  const base = await today('7', { owner: true });
  const add = (n, total, at, status, ship, pay) =>
    q(
      `INSERT INTO "order" (order_number, status, cart_id, currency, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount,
    tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, created_at) VALUES ($1,$3,1,'VND',$2,$2,$2,$2,1,0,0,0,$2,$5,$4,((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + $6::interval) AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
      [n, total, status, ship, pay, at]
    );
  await add('30001', 500, '0 min', 'new', 'pending', 'cod_pending'); // midnight in Viet Nam is still yesterday in UTC
  await add('30002', 300, '-1 min', 'completed', 'delivered', 'cod_captured');
  await add('30003', 900, '0 min', 'canceled', 'pending', 'canceled');
  await add('30004', 200, '-2 days', 'processing', 'delivered', 'cod_pending');
  const d = await today('7', { owner: true });
  const diff = k => d.sales.at(k).total - base.sales.at(k).total;
  assert.equal(d.sales.length, 7);
  assert.deepEqual([diff(-1), diff(-2), diff(-3)], [500, 300, 200]);
  assert.deepEqual(
    [
      d.figures.today - base.figures.today,
      d.figures.orders - base.figures.orders,
      d.figures.yesterday - base.figures.yesterday
    ],
    [500, 1, 300]
  );
  assert.deepEqual([d.todo.ship - base.todo.ship, d.todo.collect - base.todo.collect], [1, 1]);
  assert.equal((await today('12', { owner: true })).sales.length, 12);
  await code(today('9', { owner: true }), 'INVALID_INPUT');
});
