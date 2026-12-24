import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { cleanup, customer, pool } from './setup.mjs';

const V = await import('../dist/services/privacy.js');
const O = await import('../dist/services/organizations.js');
const A = await import('../dist/services/admin.js');
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c);
    return true;
  });
const q = async (sql, args) => (await pool.query(sql, args)).rows;
after(cleanup);

let n = 0;
async function order(cu, createdAt) {
  const [a] = await q(
    `INSERT INTO order_address (recipient, telephone, address_line_1, country) VALUES ('Nguyễn A','+84900000000','1 Lê Lợi','VN') RETURNING order_address_id AS id`
  );
  const [o] = await q(
    `INSERT INTO "order" (order_number, status, cart_id, currency, customer_id, customer_email, customer_full_name, user_ip, user_agent, sub_total, sub_total_incl_tax, sub_total_with_discount,
    sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, shipping_address_id, created_at)
    VALUES ($1,'completed',1,'VND',$2,$3,'Nguyễn A','1.1.1.1','UA',1,1,1,1,1,0,0,0,1000,$4,$5) RETURNING order_id AS id`,
    [`T${++n}`, cu.customer_id, cu.email, a.id, createdAt]
  );
  return { id: o.id, address: a.id };
}
const read = async o =>
  (
    await q(
      `SELECT o.*, a.recipient, a.telephone FROM "order" o JOIN order_address a ON a.order_address_id = o.shipping_address_id WHERE order_id = $1`,
      [o.id]
    )
  )[0];

test('consent keeps its history and export covers only this customer', async () => {
  const a = await customer('anna');
  const b = await customer('binh');
  await V.recordConsent(a, { purpose: 'marketing', granted: true, policyVersion: 'v1' });
  const now = await V.recordConsent(a, { purpose: 'marketing', granted: false, policyVersion: 'v1' });
  assert.equal(now[0].granted, false);
  await order(b, new Date());
  await order(a, new Date());
  const data = await V.exportData(a);
  assert.equal(data.consents.length, 2);
  assert.equal(data.orders.length, 1);
  assert.equal(data.orderAddresses.length, 1);
  assert.ok(!JSON.stringify(data).includes('binh@test.vn'));
  assert.ok(!('password' in data.profile));
});

test('deletion: account goes now, order details go after the retention period', async () => {
  const a = await customer('chi');
  const other = await customer('dung');
  const old = await order(a, new Date('2010-01-01'));
  const recent = await order(a, new Date());
  const theirs = await order(other, new Date('2010-01-01'));
  const request = await V.requestDeletion(a);
  await code(V.requestDeletion(a), 'ALREADY_REQUESTED');
  assert.deepEqual(await V.processDeletion(request.id, 1), { status: 'retained', ordersRetained: 1 });
  await code(V.processDeletion(request.id, 1), 'ALREADY_PROCESSED');
  assert.equal((await q('SELECT 1 FROM customer WHERE customer_id = $1', [a.customer_id])).length, 0);
  let o = await read(old);
  assert.deepEqual([o.customer_email, o.recipient, o.telephone, Number(o.grand_total)], [null, null, null, 1000]);
  o = await read(recent);
  assert.equal(o.recipient, 'Nguyễn A');
  assert.equal(o.user_ip, null);
  assert.equal((await read(theirs)).recipient, 'Nguyễn A');
  await V.finishRetained(new Date(Date.now() + 11 * 366 * 86400e3));
  assert.equal((await read(recent)).recipient, null);
  assert.equal(
    (await q('SELECT status FROM vn_deletion_request WHERE uuid = $1', [request.id]))[0].status,
    'completed'
  );
});

test('the only owner of a shared organization must hand it over first', async () => {
  const a = await customer('em');
  const org = await O.createOrganization(a, { name: 'Shared' });
  await pool.query(
    `INSERT INTO saas_organization_member SELECT organization_id, $2, 'member' FROM saas_organization WHERE uuid = $1`,
    [org.id, (await customer('giang')).customer_id]
  );
  await code(V.requestDeletion(a), 'ORGANIZATION_NEEDS_OWNER');
});

test('admin roles keep one owner and the audit log cannot be changed', async () => {
  const [owner] = await q('SELECT * FROM admin_user');
  await code(A.setAdminRole(owner.uuid, 'viewer'), 'LAST_OWNER');
  await code(A.setAdminRole(owner.uuid, 'toString'), 'INVALID_INPUT');
  await pool.query(`INSERT INTO vn_admin_audit (route_id, method, path, status_code) VALUES ('x','POST','/x',200)`);
  await assert.rejects(pool.query('DELETE FROM vn_admin_audit'), /append-only/);
});

test('settings: saved keys win over .env, secrets are never returned, empty goes back', async () => {
  const C = await import('../dist/services/config.js');
  assert.equal(C.readConfig().keys.payosApiKey.from, 'env');
  const r = await C.saveConfig({ payosApiKey: 'super-secret-1234', graceDays: 3, xinvoiceSeries: '1C26TBB' });
  assert.deepEqual(r.keys.payosApiKey, { from: 'admin', hint: '1234' });
  assert.ok(!JSON.stringify(r).includes('super-secret'));
  assert.equal(r.graceDays, 3);
  assert.equal(C.credential('payosApiKey'), 'super-secret-1234');
  assert.equal((await C.saveConfig({ payosApiKey: '' })).keys.payosApiKey.from, 'env');
  assert.equal(C.readConfig().graceDays, 3, 'other settings stay');
  await code(C.saveConfig({ graceDays: -1 }), 'INVALID_INPUT');
  await code(C.saveConfig({ xinvoiceUrl: 'file:///etc/passwd' }), 'INVALID_INPUT');
  await code(C.saveConfig({ __proto__x: 1 }), 'INVALID_INPUT');
  await code(C.saveConfig({ xinvoiceSeries: 'abc' }), 'INVALID_INPUT');
});

test('stored role names expand to the current route list', async () => {
  assert.equal(await A.routesFor('*'), '*');
  assert.ok((await A.routesFor('role:viewer')).split(',').includes('saasAdminPlans'));
  assert.ok(!(await A.routesFor('role:accountant')).includes('saasAdminSettings'));
  assert.equal(
    (await A.routesFor('role:made-up')).split(',').filter(r => /^saasAdmin(?!Today|Ai|Mcp)/.test(r)).length,
    0
  );
});
