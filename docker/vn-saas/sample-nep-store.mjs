// Fills the practice clothing store (docker-compose.nep.yml): products, shelves, policies, email, workflows, COD, transfer and shipping.
// The container runs it by itself on the first start. By hand: docker compose -f docker-compose.nep.yml exec app node sample-nep-store.mjs
// Settings and data you already have are kept. Run it again and nothing is duplicated.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import pg from 'pg';

const THEME = 'nep';
const cli = process.env.EVERSHOP_CLI || 'node_modules/@evershop/evershop/dist/bin/evershop.js';
const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_PASSWORD: password, DB_NAME: database } = process.env;
const db = new pg.Client({ host, port, user, password, database });
await db.connect();
const rows = async (sql, args) => (await db.query(sql, args)).rows;

const [{ n: own }] = await rows(`select count(*)::int n from product where sku not like 'NEP-%'`);
if (own && !process.argv.includes('--force')) {
  console.error(
    `This store already has ${own} products of its own, so nothing was added.\nTo add the sample products next to them: node sample-nep-store.mjs --force`
  );
  process.exit(1);
}

const evershop = (...args) => {
  const { status } = spawnSync(process.execPath, [cli, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (status) throw new Error(`evershop ${args[0]} failed`);
};
console.log('Adding products, categories and pages. This takes about a minute.');
evershop('seed', '--attributes', '--categories', '--collections', '--products', '--pages');
console.log('Adding the home page, menus and banner.');
evershop('theme:active', THEME, '--content-only', '-y');

const [{ n: made }] = await rows(`select count(*)::int n from product where sku like 'NEP-%'`);
if (!made) throw new Error('No sample product was created. See the messages above.');

await db.query('begin');
const setting = (name, value) =>
  db.query(`insert into setting (name, value, is_json) values ($1, $2, false) on conflict (name) do nothing`, [
    name,
    value
  ]);
mkdirSync('media/nep', { recursive: true });
if (!existsSync('media/nep/logo.png')) copyFileSync(`themes/${THEME}/public/sample/logo.png`, 'media/nep/logo.png');
const { rowCount: newLogo } = await setting('logo', '/assets/nep/logo.png');
if (newLogo) {
  await setting('logoWidth', '477');
  await setting('logoHeight', '290');
}
await setting('storeName', 'NẾP');
await setting('storeDescription', 'Áo thun, polo, quần short và quần dài mặc mỗi ngày.');
await setting('storeCountry', 'VN');
await setting('adminLanguage', 'vi');
await setting('codPaymentStatus', '1');
await setting('codDisplayName', 'Thanh toán khi nhận hàng');

// EverShop's page seeder leaves out the short addresses (/chon-size), so add them here.
await db.query(`insert into url_rewrite (entity_type, entity_uuid, request_path, target_path)
  select 'cms_page', p.uuid, '/' || d.url_key, '/page/' || d.url_key
  from cms_page p join cms_page_description d on d.cms_page_description_cms_page_id = p.cms_page_id
  on conflict (entity_uuid) do nothing`);

if (!(await rows(`select 1 from shipping_zone_country where country = 'VN'`)).length) {
  const [zone] = await rows(`insert into shipping_zone (name) values ('Việt Nam') returning shipping_zone_id id`);
  await db.query(`insert into shipping_zone_country (zone_id, country) values ($1, 'VN')`, [zone.id]);
  await db.query(`insert into shipping_zone_provider (zone_id, provider_code) values ($1, 'core')`, [zone.id]);
  await db.query(`insert into core_shipping_method (name) values ('Giao tiêu chuẩn') on conflict (name) do nothing`);
  await db.query(
    `insert into core_shipping_method_rate (method_id, zone_id, cost)
    select core_shipping_method_id, $1, 30000 from core_shipping_method where name = 'Giao tiêu chuẩn'`,
    [zone.id]
  );
}
// A place on the shelves for every piece: A shirts, B trousers, C sport, D underwear.
await db.query(`insert into vn_shelf (product_id, place)
  select p.product_id, case d.url_key when 'ao' then 'A' when 'quan' then 'B' when 'do-the-thao' then 'C' else 'D' end || '-' || lpad((dense_rank() over (partition by p.category_id order by p.variant_group_id))::text, 2, '0') || '-' || upper(split_part(reverse(split_part(reverse(p.sku), '-', 1)), '-', 1))
  from product p join category_description d on d.category_description_category_id = p.category_id where p.sku like 'NEP-%' on conflict do nothing`);
await db.query('commit');
const [admin] = await rows('select * from admin_user order by admin_user_id limit 1');
await db.end();

// The parts below use the extension's own functions, so they are checked the same way as in the admin.
const dist = './extensions/vn-saas/dist/services';
const { saveConfig } = await import(`${dist}/config.js`);
const { listPolicies, savePolicy } = await import(`${dist}/legal/policies.js`);
const { listFlows, saveFlow, switchFlow } = await import(`${dist}/flow/admin.js`);
const { TEMPLATES } = await import(`${dist}/flow/templates.js`);
await saveConfig({
  bankOrders: true,
  bankInstructions: 'Ngân hàng Thử Nghiệm\nSố tài khoản: 0000 0000 0000\nChủ tài khoản: CUA HANG NEP DEMO',
  legalName: 'Cửa hàng NẾP (demo)',
  legalRep: 'Người Demo',
  legalRegNo: 'DEMO-0001',
  legalRegDate: '01/01/2026',
  legalRegPlace: 'Nơi cấp demo',
  legalTaxCode: '0000000000',
  legalAddress: 'Số 1 Đường Demo, Hà Nội',
  legalPhone: '0900 000 000',
  legalEmail: 'demo@nep.example',
  dataPlace: 'Máy tính chạy bản demo',
  ...(process.env.DEMO_SMTP
    ? { smtpHost: process.env.DEMO_SMTP, smtpPort: 1025, smtpFrom: 'NẾP <demo@nep.example>' }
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
  const plain = steps => steps.filter(s => s.action !== 'notify'); // no Telegram or Zalo on a practice store
  for (const key of ['transfer', 'auto_confirm', 'confirmed_mail', 'out_mail', 'failed', 'thanks']) {
    const t = TEMPLATES.find(x => x.key === key);
    const f = await saveFlow(null, { name: t.name, definition: { ...t.definition, steps: plain(t.definition.steps) } });
    await switchFlow(f.id, true, admin);
  }
}
console.log(`Done: ${made} sample SKUs (every size and colour counts as one).`);
process.exit(0);
