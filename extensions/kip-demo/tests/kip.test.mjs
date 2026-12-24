import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { cleanup, customer, pool } from '../../vn-saas/tests/setup.mjs';

const S = await import('../../vn-saas/dist/services/subscriptions.js');
const O = await import('../../vn-saas/dist/services/organizations.js');
const { default: migrate } = await import('../dist/migration/Version-1.0.0.js');
const K = await import('../dist/services/board.js');
const { monday } = await import('../dist/ui/plan.js');

const week = monday(new Date());
const code = (p, c) =>
  assert.rejects(p, e => {
    assert.equal(e.code, c);
    return true;
  });
const people = n => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Người ${i}`, wage: 25000 }));
const stores = n => Array.from({ length: n }, (_, i) => ({ id: `q${i}`, name: `Quán ${i}` }));
let org;

before(async () => {
  await migrate(pool);
  const f = (staff, places, out) => [
    { key: 'nhan-vien', type: 'limit', limit: staff },
    { key: 'cua-hang', type: 'limit', limit: places },
    ...(out ? [{ key: 'xuat-bang-cong', type: 'boolean' }] : [])
  ];
  await S.savePlan({ code: 'nho', name: 'Nhỏ', price: 0, interval: 'month', vatRate: 'KCT', features: f(5, 1) });
  await S.savePlan({
    code: 'lon',
    name: 'Lớn',
    price: 100000,
    trialDays: 14,
    interval: 'month',
    vatRate: 'KCT',
    features: f(null, 3, true)
  });
  const { id } = await O.createOrganization(await customer(), { name: 'Quán' });
  [org] = (await pool.query('SELECT * FROM saas_organization WHERE uuid = $1', [id])).rows;
});
after(cleanup);

test('nothing opens without a plan', () => code(K.board(org, { week }), 'KIP_NO_PLAN'));

test('the plan sets how many people and places fit, and who may export', async () => {
  await S.subscribe(org.organization_id, 'lon');
  await K.saveSetup(org, { staff: people(8), stores: stores(3) });
  await code(K.saveSetup(org, { staff: people(8), stores: stores(4) }), 'KIP_STORE_LIMIT');
  await K.saveWeek(org, { week, store: 'q0', cells: { '0-s': ['p0', 'p1', 'gone'] } });
  assert.match((await K.timesheet(org, { week })).csv, /"Người 0",5,25000,125000/);
  // A smaller plan: everyone stays on the list, but it may only shrink.
  await S.changePlan(org.organization_id, 'nho');
  assert.equal((await K.board(org, { week }, 'owner')).staff.length, 8);
  await K.saveSetup(org, { staff: people(7), stores: stores(1) });
  await code(K.saveSetup(org, { staff: people(8), stores: stores(1) }), 'KIP_STAFF_LIMIT');
  await code(K.timesheet(org, { week }), 'KIP_NO_EXPORT');
});

test('members never receive wages', async () => {
  assert.equal((await K.board(org, { week }, 'owner')).staff[0].wage, 25000);
  assert.deepEqual(Object.keys((await K.board(org, { week }, 'member')).staff[0]), ['id', 'name']);
});
