// Fills the practice software store (docker-compose.kip.yml): plans, policies, email, workflows and one customer with a running team.
// The container runs it by itself on the first start. By hand: docker compose -f docker-compose.kip.yml exec app node sample-kip-store.mjs
// Settings and data you already have are kept. Run it again and nothing is duplicated.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const cli = process.env.EVERSHOP_CLI || 'node_modules/@evershop/evershop/dist/bin/evershop.js';
const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_PASSWORD: password, DB_NAME: database } = process.env;
const db = new pg.Client({ host, port, user, password, database });
await db.connect();
const rows = async (sql, args) => (await db.query(sql, args)).rows;
if (
  spawnSync(process.execPath, [cli, 'theme:active', 'kip', '--content-only', '-y'], {
    stdio: ['ignore', 'ignore', 'inherit']
  }).status
)
  throw new Error('evershop theme:active failed');

const setting = (name, value) =>
  db.query(`insert into setting (name, value, is_json) values ($1, $2, false) on conflict (name) do nothing`, [
    name,
    value
  ]);
mkdirSync('media/kip', { recursive: true });
if (!existsSync('media/kip/logo.png')) copyFileSync('themes/kip/public/sample/logo.png', 'media/kip/logo.png');
if ((await setting('logo', '/assets/kip/logo.png')).rowCount) {
  await setting('logoWidth', '541');
  await setting('logoHeight', '207');
}
for (const [k, v] of Object.entries({
  storeName: 'Kíp',
  storeDescription: 'Phần mềm xếp ca cho quán ăn và quán cà phê.',
  storeCountry: 'VN',
  adminLanguage: 'vi'
}))
  await setting(k, v);
const [admin] = await rows('select * from admin_user order by admin_user_id limit 1');

// The parts below use the extensions' own functions, so they are checked the same way as in the admin.
const dist = './extensions/vn-saas/dist/services';
const { saveConfig } = await import(`${dist}/config.js`);
const { listPolicies, savePolicy } = await import(`${dist}/legal/policies.js`);
const { listFlows, saveFlow, switchFlow } = await import(`${dist}/flow/admin.js`);
const { TEMPLATES } = await import(`${dist}/flow/templates.js`);
const { adminPlans, savePlan, subscribe } = await import(`${dist}/subscriptions.js`);
const { createOrganization } = await import(`${dist}/organizations.js`);
await saveConfig({
  legalName: 'Phần mềm Kíp (demo)',
  legalRep: 'Người Demo',
  legalRegNo: 'DEMO-0002',
  legalRegDate: '01/01/2026',
  legalRegPlace: 'Nơi cấp demo',
  legalTaxCode: '0000000000',
  legalAddress: 'Số 2 Đường Demo, Hà Nội',
  legalPhone: '0900 000 000',
  legalEmail: 'demo@kip.example',
  dataPlace: 'Máy tính chạy bản demo',
  ...(process.env.DEMO_SMTP
    ? { smtpHost: process.env.DEMO_SMTP, smtpPort: 1025, smtpFrom: 'Kíp <demo@kip.example>' }
    : {})
});
for (const p of await listPolicies())
  if (!p.version)
    await savePolicy(
      p.id,
      {
        title: p.title,
        body: `Nội dung mẫu cho bản demo.\n\n${p.body.replace(/\[(?:điền|chọn)[^\]]*\]/gi, '7')}`,
        publish: true
      },
      'demo'
    );
if (!(await listFlows()).length) {
  const mail = (name, trigger, subject, text) => ({
    name,
    definition: {
      trigger,
      steps: [{ type: 'do', action: 'email', input: { to: 'customer', subject, text, marketing: false } }]
    }
  });
  // No Telegram or Zalo on a practice store.
  const quiet = steps =>
    steps
      .filter(s => s.action !== 'notify')
      .map(s => ({ ...s, ...(s.yes ? { yes: quiet(s.yes), no: quiet(s.no) } : {}) }));
  const overdue = TEMPLATES.find(t => t.key === 'plan_overdue');
  for (const f of [
    mail(
      'Chào khách khi gói bắt đầu',
      'plan_started',
      'Bảng ca của bạn đã mở',
      `Chào {{ customer.name }},\n\nGói {{ plan.name }} đã chạy. Mở bảng ca tại ${process.env.EVERSHOP_HOME_URL}/kip, thêm nhân viên rồi xếp ca tuần đầu tiên.`
    ),
    mail(
      'Xác nhận đã nhận tiền gói',
      'plan_paid',
      'Đã nhận thanh toán gói {{ plan.name }}',
      'Chào {{ customer.name }},\n\nKíp đã nhận tiền của bạn. Hóa đơn nằm ở {{ plan.url }}.'
    ),
    { name: overdue.name, definition: { ...overdue.definition, steps: quiet(overdue.definition.steps) } }
  ]) {
    const made = await saveFlow(null, f);
    await switchFlow(made.id, true, admin);
  }
}

const features = (staff, stores, sheet, seats) => [
  { key: 'nhan-vien', label: 'Nhân viên trong bảng ca', type: 'limit', limit: staff },
  { key: 'cua-hang', label: 'Quán', type: 'limit', limit: stores },
  { key: 'seats', label: 'Tài khoản đăng nhập', type: 'limit', limit: seats },
  ...(sheet ? [{ key: 'xuat-bang-cong', label: 'Xuất bảng công ra Excel', type: 'boolean' }] : [])
];
if (!(await adminPlans()).length)
  for (const p of [
    // KCT: software is not subject to VAT. Ask an accountant before using this in a real shop.
    {
      code: 'quan-nho',
      name: 'Quán nhỏ',
      price: 0,
      interval: 'month',
      trialDays: 0,
      features: features(5, 1, false, 2)
    },
    {
      code: 'mot-quan',
      name: 'Một quán',
      price: 149000,
      interval: 'month',
      trialDays: 14,
      features: features(25, 1, true, 10)
    },
    {
      code: 'nhieu-quan',
      name: 'Nhiều quán',
      price: 399000,
      interval: 'month',
      trialDays: 0,
      features: features(null, 10, true, 50)
    },
    {
      code: 'mot-quan-nam',
      name: 'Một quán (năm)',
      price: 1490000,
      interval: 'year',
      trialDays: 14,
      features: features(25, 1, true, 10)
    },
    {
      code: 'nhieu-quan-nam',
      name: 'Nhiều quán (năm)',
      price: 3990000,
      interval: 'year',
      trialDays: 0,
      features: features(null, 10, true, 50)
    }
  ])
    await savePlan({ ...p, vatRate: 'KCT', active: true });

// One customer to look around with: khach@kip.example / kipdemo123
if (!(await rows(`select 1 from customer where email = 'khach@kip.example'`)).length) {
  const { hashSync } = createRequire(createRequire(import.meta.url).resolve('@evershop/evershop/package.json'))(
    'bcryptjs'
  );
  const [customer] = await rows(
    `insert into customer (email, password, full_name, status, group_id) values ('khach@kip.example', $1, 'Chủ quán Demo', 1, (select min(customer_group_id) from customer_group)) returning *`,
    [hashSync('kipdemo123', 10)]
  );
  const org = await createOrganization(customer, { name: 'Quán Hiên' });
  const [{ organization_id: id }] = await rows('select organization_id from saas_organization where uuid = $1', [
    org.id
  ]);
  await subscribe(id, 'mot-quan');
  const { monday } = await import('./extensions/kip-demo/dist/ui/plan.js');
  const { saveSetup, saveWeek } = await import('./extensions/kip-demo/dist/services/board.js');
  const team = { organization_id: id, name: 'Quán Hiên' };
  await saveSetup(team, {
    stores: [{ id: 'q1', name: 'Quán Hiên' }],
    staff: [
      ['hanh', 'Hạnh', 28000],
      ['tu', 'Tú', 26000],
      ['ngan', 'Ngân', 26000],
      ['bao', 'Bảo', 25000],
      ['khoa', 'Khoa', 25000],
      ['my', 'My', 27000]
    ].map(([i, name, wage]) => ({ id: i, name, wage }))
  });
  const cells = Object.fromEntries(
    [0, 1, 2, 3, 4, 5, 6]
      .flatMap(d => [
        [`${d}-s`, d % 2 ? ['hanh', 'my'] : ['hanh', 'bao']],
        [`${d}-t`, d % 2 ? ['bao'] : ['ngan']],
        [`${d}-c`, d % 2 ? ['ngan', 'khoa'] : ['tu', 'khoa']]
      ])
      .filter(([k]) => k !== '6-s')
  );
  for (const move of [-1, 0]) await saveWeek(team, { store: 'q1', week: monday(new Date(), move), cells });
}
await db.end();
console.log('Done: 5 plans and one sample team.');
process.exit(0);
