import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import express from 'express';
import { cleanup, pool } from './setup.mjs';

const { CANONICAL_SHIPMENT_STATUSES, registerShipmentStatus } = await import('@evershop/evershop/oms/services');
const { registerPayments } = await import('../dist/services/pay/register.js');
const mod = m =>
  import(
    new URL(
      `./modules/${m}/bootstrap.js`,
      import.meta.resolve('@evershop/evershop/lib/helpers').replace('/lib/helpers.js', '/')
    ).href
  );
const { createApiKey, listApiKeys, revokeApiKey } = await import('../dist/services/api/keys.js');
const { openapi } = await import('../dist/services/api/openapi.js');
const { OPERATIONS, SCOPES, SCHEMAS } = await import('../dist/services/api/operations.js');
const { default: door } = await import('../dist/api/vnApi/vnApi.js');

const q = async (sql, args) => (await pool.query(sql, args)).rows,
  OWNER = { email: 'owner@test.vn' };
let server,
  base,
  all,
  n = 0;
const key = async (...scopes) => (await createApiKey(OWNER, { name: 'Đối tác', scopes, days: 30 })).key;
async function call(method, path, { as = all, body, type = 'application/json' } = {}) {
  const r = await fetch(base + path, {
    method,
    headers: {
      ...(as ? { authorization: `Bearer ${as}` } : {}),
      ...(body === undefined ? {} : { 'content-type': type })
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const out = await r.json();
  return { status: r.status, code: out.error?.code, data: out.data };
}
async function order({ payment = 'cod_pending' } = {}) {
  const [p] = await q(`SELECT product_id FROM product WHERE sku = 'AO/1'`);
  const [a] = await q(
    `INSERT INTO order_address (recipient, telephone, country, administrative_area, address_line_1) VALUES ('Lan','0900000001','VN','VN-HN','12 Hàng Bông') RETURNING order_address_id AS id`
  );
  const [o] = await q(
    `INSERT INTO "order" (order_number, status, cart_id, currency, customer_full_name, customer_email, sub_total, sub_total_incl_tax, sub_total_with_discount, sub_total_with_discount_incl_tax, total_qty, tax_amount, tax_amount_before_discount, shipping_tax_amount, grand_total, payment_status, shipment_status, payment_method, payment_method_name, shipping_address_id, placed_at)
    VALUES ($1,'new',$2,'VND','Lan','lan@test.vn',400000,400000,400000,400000,2,0,0,0,400000,$3,'pending','cod','COD',$4, now()) RETURNING order_id, order_number`,
    [`D${++n}`, n, payment, a.id]
  );
  await q(
    `INSERT INTO order_item (order_item_order_id, product_id, product_sku, product_name, product_price, product_price_incl_tax, qty, final_price, final_price_incl_tax, tax_percent, tax_amount, tax_amount_before_discount, discount_amount, line_total, line_total_with_discount, line_total_incl_tax, line_total_with_discount_incl_tax)
    VALUES ($1,$2,'AO/1','Áo thử',200000,200000,2,200000,200000,0,0,0,0,400000,400000,400000,400000)`,
    [o.order_id, p.product_id]
  );
  return o.order_number;
}
before(async () => {
  await (await mod('oms')).default();
  await (await mod('cod')).default();
  registerPayments();
  for (const [code, detail] of Object.entries(CANONICAL_SHIPMENT_STATUSES))
    if (['in_transit', 'out_for_delivery', 'attempt_fail', 'returned'].includes(code))
      registerShipmentStatus(code, detail);
  const [pack] = await q('SELECT package_id AS id FROM package LIMIT 1');
  for (const sku of ['AO/1', 'AO-2', 'AO-3']) {
    const [p] = await q(
      `INSERT INTO product (type, sku, price, status, visibility, weight, package_id) VALUES ('simple',$1,200000,true,true,0.2,$2) RETURNING product_id AS id`,
      [sku, sku === 'AO-3' ? null : pack.id]
    );
    await q('INSERT INTO product_description (product_description_product_id, name, url_key) VALUES ($1,$2,$3)', [
      p.id,
      'Áo thử',
      sku.toLowerCase().replace('/', '-')
    ]);
    await q(
      'INSERT INTO product_inventory (product_inventory_product_id, qty, manage_stock, stock_availability) VALUES ($1,10,true,true)',
      [p.id]
    );
  }
  const app = express();
  app.use((r, _, next) => {
    r.locals = {};
    next();
  });
  app.use(express.json());
  app.all(/^\/api\/v1\/(.*)$/, (r, s, next) => {
    r.params.rest = r.params[0];
    return door(r, s, next);
  });
  await new Promise(r => {
    server = app.listen(0, '127.0.0.1', r);
  });
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
  all = await key(...Object.keys(SCOPES));
});
after(async () => {
  server.close();
  await cleanup();
});

test('a key opens only what it was given, and nothing after it is taken back', async () => {
  assert.equal((await call('GET', '/orders', { as: null })).code, 'API_KEY_INVALID');
  assert.equal((await call('GET', '/orders', { as: 'vnk_wrong' })).code, 'API_KEY_INVALID');
  for (const o of OPERATIONS) {
    const none = await key(...Object.keys(SCOPES).filter(s => s !== o.scope));
    const r = await call(o.method, o.path.replace('{sku}', 'AO-2').replace('{number}', 'x'), {
      as: none,
      body: o.method === 'GET' ? undefined : {}
    });
    assert.deepEqual([o.id, r.status, r.code], [o.id, 403, 'SCOPE_MISSING']);
  }
  const mine = await createApiKey(OWNER, { name: 'Tạm', scopes: ['stock:read'], days: 0 });
  assert.equal((await call('GET', '/stock', { as: mine.key })).status, 200);
  await revokeApiKey(mine.id);
  assert.equal((await call('GET', '/stock', { as: mine.key })).status, 401);
  const old = await key('stock:read');
  await q(`UPDATE vn_api_key SET expires_at = now() - interval '1 second' WHERE hint = $1`, [old.slice(-4)]);
  assert.equal((await call('GET', '/stock', { as: old })).status, 401);
  await assert.rejects(createApiKey(OWNER, { name: 'x', scopes: ['admin'], days: 1 }), /scopes/);
  await assert.rejects(createApiKey(OWNER, { name: 'x', scopes: [], days: 1 }), /scopes/);
  assert.ok(!JSON.stringify(await listApiKeys()).includes(all));
  assert.equal((await q('SELECT count(*)::int n FROM vn_api_key WHERE key_hash LIKE $1', ['vnk%']))[0].n, 0);
});
test('addresses that do not exist', async () => {
  assert.deepEqual(['GET /nope', 'DELETE /orders', 'GET /products/%E0%A4%A', 'GET /products/none'].length, 4);
  assert.equal((await call('GET', '/nope')).code, 'NOT_FOUND');
  assert.equal((await call('GET', '/constructor')).code, 'NOT_FOUND');
  assert.equal((await call('PATCH', '/orders', { body: {} })).code, 'METHOD_NOT_ALLOWED');
  assert.equal((await call('GET', '/products/none')).code, 'SKU_NOT_FOUND');
  assert.equal((await call('POST', '/stock', { body: {}, type: 'text/plain' })).code, 'JSON_REQUIRED');
});
test('lists go on where they stopped, without gaps or repeats', async () => {
  const seen = [];
  let cursor;
  do {
    const { data } = await call('GET', `/products?limit=1${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...data.items.map(i => i.sku));
    cursor = data.next;
  } while (cursor);
  assert.deepEqual([...seen].sort(), ['AO-2', 'AO-3', 'AO/1']);
  const stock = await call('GET', '/stock?limit=2');
  assert.equal(stock.data.items.length, 2);
  assert.equal((await call('GET', `/stock?limit=2&cursor=${stock.data.next}`)).data.items.length, 1);
  assert.deepEqual(
    (await call('GET', '/stock?sku=ao/1,zzz')).data.items.map(i => i.sku),
    ['AO/1']
  );
  for (const bad of ['limit=0', 'limit=1000', 'cursor=abc', 'updatedSince=hom-qua'])
    assert.equal((await call('GET', `/products?${bad}`)).code, 'INVALID_INPUT', bad);
  assert.equal(
    (await call('GET', `/products?updatedSince=${encodeURIComponent(new Date(Date.now() + 60000).toISOString())}`)).data
      .items.length,
    0
  );
});
test('prices and stock', async () => {
  const p = await call('PATCH', '/products/ao%2F1', { body: { price: 150000, onSale: false } });
  assert.deepEqual(
    [p.data.sku, p.data.price, p.data.onSale, p.data.name, p.data.stock],
    ['AO/1', 150000, false, 'Áo thử', 10]
  );
  for (const body of [{}, { price: -1 }, { price: '5' }, { onSale: 'yes' }])
    assert.equal((await call('PATCH', '/products/AO-2', { body })).code, 'INVALID_INPUT');
  assert.equal((await call('PATCH', '/products/AO-3', { body: { price: 5 } })).code, 'CANNOT_CHANGE');
  const s = await call('POST', '/stock', { body: { kind: 'receive', note: 'PN-1', items: [{ sku: 'AO-2', qty: 5 }] } });
  assert.equal(s.data.items[0].stock, 15);
  assert.equal((await q(`SELECT by_who FROM vn_stock_move ORDER BY move_id DESC LIMIT 1`))[0].by_who, 'API Đối tác');
  assert.equal(
    (
      await call('POST', '/stock', {
        body: {
          kind: 'count',
          note: 'x',
          items: [
            { sku: 'AO-2', qty: 1 },
            { sku: 'no', qty: 1 }
          ]
        }
      })
    ).code,
    'SKU_NOT_FOUND'
  );
  assert.equal((await call('GET', '/stock?sku=AO-2')).data.items[0].stock, 15);
});
test('an order from the first step to the door', async () => {
  const no = await order();
  const first = await call('GET', `/orders/${no}`);
  assert.deepEqual(
    [first.data.step, first.data.customer.phone, first.data.items[0].qty, first.data.parcel],
    ['confirm', '0900000001', 2, null]
  );
  assert.ok(!JSON.stringify(first.data).includes('_uuid'));
  for (const from of ['confirm', 'pick', 'pack'])
    assert.equal((await call('POST', `/orders/${no}/next`, { body: { from } })).status, 200);
  assert.equal((await call('POST', `/orders/${no}/next`, { body: { from: 'pack' } })).code, 'STEP_CHANGED');
  assert.equal(
    (await call('POST', `/orders/${no}/parcel/status`, { body: { status: 'delivered' } })).code,
    'NO_PARCEL'
  );
  const sent = await call('POST', `/orders/${no}/parcel`, { body: { trackingNumber: 'GHN1' } });
  assert.deepEqual([sent.data.step, sent.data.parcel.trackingNumber], ['sent', 'GHN1']);
  for (const status of ['in_transit', 'out_for_delivery', 'delivered'])
    assert.equal((await call('POST', `/orders/${no}/parcel/status`, { body: { status } })).status, 200, status);
  assert.equal((await call('GET', `/orders/${no}`)).data.step, 'done');
  assert.equal((await call('GET', '/orders?step=done')).data.items.length, 1);
  assert.equal((await call('GET', '/orders?step=x')).code, 'INVALID_INPUT');
  const waiting = await order({ payment: 'bank_transfer_pending' });
  assert.equal(
    (await call('POST', `/orders/${waiting}/next`, { body: { from: 'confirm' } })).code,
    'ORDER_NOT_PAID_YET'
  );
  assert.equal((await call('POST', `/orders/${waiting}/cancel`, { body: { reason: 'Đổi ý' } })).data.step, 'canceled');
});
test('changes and refusals are written down, good reads are not', async () => {
  await new Promise(r => setTimeout(r, 200));
  const { calls } = await listApiKeys();
  assert.ok(calls.length && calls.every(c => c.method !== 'GET' || c.status >= 400));
  assert.ok(calls.some(c => c.code === 'STEP_CHANGED' && c.ip));
});
test('the docs say what the server really answers', async () => {
  await q(`INSERT INTO customer (email, password, full_name, status) VALUES ('k@test.vn','x','Khách',1)`);
  const doc = openapi(),
    ajv = new Ajv({ strict: false });
  addFormats(ajv);
  // Every field that comes back must be described, so nothing leaves the store unnoticed.
  const closed = s =>
    s && typeof s === 'object'
      ? Array.isArray(s)
        ? s.map(closed)
        : {
            ...Object.fromEntries(Object.entries(s).map(([k, v]) => [k, closed(v)])),
            ...(s.properties && s.type?.includes?.('object') && !s.additionalProperties
              ? { additionalProperties: false }
              : {})
          }
      : s;
  ajv.addSchema({ $id: 'doc', components: { schemas: closed(SCHEMAS) } });
  const no = await order();
  for (const o of OPERATIONS.filter(x => x.method === 'GET')) {
    const { data, status } = await call('GET', o.path.replace('{sku}', 'AO-2').replace('{number}', no));
    assert.equal(status, 200);
    const check = ajv.compile(
      JSON.parse(JSON.stringify(closed(o.returns)).replaceAll('#/components', 'doc#/components'))
    );
    assert.ok(check(data), `${o.id}: ${ajv.errorsText(check.errors)}`);
    if (data.items) assert.ok(data.items.length, o.id);
  }
  assert.equal(Object.values(doc.paths).flatMap(p => Object.keys(p)).length, OPERATIONS.length);
  assert.equal((await fetch(`${base}/openapi.json`)).status, 200);
  assert.equal(new Set(OPERATIONS.map(o => o.id)).size, OPERATIONS.length);
});
