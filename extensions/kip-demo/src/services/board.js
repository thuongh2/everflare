import { fail, integer, one, pool, rows, text } from '../../../vn-saas/dist/lib/core.js';
import { entitlements } from '../../../vn-saas/dist/services/entitlements.js';
import { cell, DAYS, monday, sheet, SHIFTS } from '../ui/plan.js';

const ID = /^[a-z0-9]{1,20}$/;
const KEYS = new Set(DAYS.flatMap((_, d) => SHIFTS.map(s => cell(d, s.id))));
/** Names of the plan features that this software reads. They are set in the admin, Gói thuê bao, Các gói. */
const STAFF = 'nhan-vien',
  STORES = 'cua-hang',
  EXPORT = 'xuat-bang-cong';
const limitOf = (access, key) => (access.features[key] ? access.features[key].limit : 0);

/** What the plan of this team allows. No live plan: nothing opens, but nothing is deleted either. */
async function allowed(org) {
  const access = await entitlements(org.organization_id);
  if (!access.access) fail(402, 'KIP_NO_PLAN', 'Đội của bạn chưa có gói đang chạy');
  return access;
}
const setupOf = async org =>
  (await one(pool, 'SELECT staff, stores FROM kip_setup WHERE organization_id = $1', [org.organization_id])) ?? {
    staff: [],
    stores: [{ id: 'q1', name: org.name.slice(0, 60) }]
  };
export function weekOf(value) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ||
    Number.isNaN(Date.parse(value)) ||
    monday(new Date(`${value}T05:00:00Z`)) !== value
  )
    fail(400, 'INVALID_INPUT', 'Tuần phải bắt đầu từ thứ 2');
  return value;
}
const storeOf = (setup, id) => (setup.stores.some(s => s.id === id) ? id : fail(404, 'NOT_FOUND', 'Không có quán này'));
const cellsOf = async (org, store, week) =>
  (
    await one(pool, 'SELECT cells FROM kip_week WHERE organization_id = $1 AND store = $2 AND week = $3', [
      org.organization_id,
      store,
      week
    ])
  )?.cells ?? {};

/** Members get the board without anyone's wage: the page hides it, and the answer does not hold it either. */
export async function board(org, query, role = 'member') {
  const access = await allowed(org),
    setup = await setupOf(org),
    week = weekOf(query.week),
    store = storeOf(setup, query.store || setup.stores[0].id);
  const staff = role === 'member' ? setup.staff.map(({ id, name }) => ({ id, name })) : setup.staff;
  return {
    ...setup,
    staff,
    week,
    store,
    cells: await cellsOf(org, store, week),
    plan: access.plan,
    limits: { staff: limitOf(access, STAFF), stores: limitOf(access, STORES), export: Boolean(access.features[EXPORT]) }
  };
}
export async function saveWeek(org, body) {
  await allowed(org);
  const setup = await setupOf(org),
    week = weekOf(body.week),
    store = storeOf(setup, body.store),
    ids = new Set(setup.staff.map(p => p.id));
  if (!body.cells || typeof body.cells !== 'object' || Array.isArray(body.cells))
    fail(400, 'INVALID_INPUT', 'cells is not valid');
  const cells = {};
  for (const [key, list] of Object.entries(body.cells)) {
    if (!KEYS.has(key) || !Array.isArray(list)) fail(400, 'INVALID_INPUT', 'cells is not valid');
    const on = [...new Set(list)].filter(id => ids.has(id)); // someone who left meanwhile
    if (on.length) cells[key] = on;
  }
  await pool.query(
    'INSERT INTO kip_week (organization_id, store, week, cells) VALUES ($1,$2,$3,$4) ON CONFLICT (organization_id, store, week) DO UPDATE SET cells = EXCLUDED.cells, saved_at = now()',
    [org.organization_id, store, week, cells]
  );
  return { cells };
}
/** More people or places than the plan allows: refused. After a smaller plan, what is already there stays and may only shrink. */
function check(list, old, limit, code, what) {
  if (limit !== null && list.length > limit && list.length > old.length)
    fail(402, code, `Gói hiện tại cho tối đa ${limit} ${what}. Nâng gói để thêm.`);
}
export async function saveSetup(org, body) {
  const access = await allowed(org),
    old = await setupOf(org);
  const read = (list, max, make) => {
    if (!Array.isArray(list) || list.length > max) fail(400, 'INVALID_INPUT', 'list is not valid');
    const seen = new Set();
    return list.map(x => {
      if (!ID.test(x?.id ?? '') || seen.has(x.id)) fail(400, 'INVALID_INPUT', 'id is not valid');
      seen.add(x.id);
      return make(x);
    });
  };
  const staff = read(body.staff, 500, p => ({
    id: p.id,
    name: text(p.name, 'Tên', 60),
    wage: integer(p.wage, 'Lương mỗi giờ', 0, 1e7)
  }));
  const stores = read(body.stores, 100, s => ({ id: s.id, name: text(s.name, 'Tên quán', 60) }));
  if (!stores.length) fail(400, 'INVALID_INPUT', 'Cần ít nhất một quán');
  check(staff, old.staff, limitOf(access, STAFF), 'KIP_STAFF_LIMIT', 'nhân viên');
  check(stores, old.stores, limitOf(access, STORES), 'KIP_STORE_LIMIT', 'quán');
  await pool.query(
    'INSERT INTO kip_setup (organization_id, staff, stores) VALUES ($1,$2,$3) ON CONFLICT (organization_id) DO UPDATE SET staff = EXCLUDED.staff, stores = EXCLUDED.stores',
    [org.organization_id, JSON.stringify(staff), JSON.stringify(stores)]
  );
  return { staff, stores };
}
/** Hours and pay of one week over all places, for the payroll. Only in plans that include it. */
export async function timesheet(org, query) {
  const access = await allowed(org);
  if (!access.features[EXPORT]) fail(402, 'KIP_NO_EXPORT', 'Gói hiện tại chưa có xuất bảng công. Nâng gói để dùng.');
  const { staff, stores } = await setupOf(org),
    week = weekOf(query.week);
  const weeks = await rows(pool, 'SELECT store, cells FROM kip_week WHERE organization_id = $1 AND week = $2', [
    org.organization_id,
    week
  ]);
  // A name that starts with = + - @ would run as a formula in Excel.
  const safe = v =>
    `"${String(v)
      .replace(/^([=+\-@\t])/, "'$1")
      .replace(/"/g, '""')}"`;
  const lines = [['Quán', 'Nhân viên', 'Số giờ', 'Lương mỗi giờ', 'Thành tiền'].map(safe).join(',')];
  for (const s of stores)
    for (const p of sheet(staff, weeks.find(w => w.store === s.id)?.cells ?? {}))
      if (p.hours) lines.push([safe(s.name), safe(p.name), p.hours, p.wage, p.pay].join(','));
  return { name: `bang-cong-${week}.csv`, csv: `\ufeff${lines.join('\r\n')}` };
}
