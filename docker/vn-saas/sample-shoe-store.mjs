// Fills an empty store with the sample shoe shop: products, pages, home page, COD and one shipping price.
//   docker compose exec app node sample-shoe-store.mjs
//   docker compose restart app
// Settings and data you already have are kept. Run it again and nothing is duplicated.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import pg from 'pg';

const THEME = 'sai';
const cli = process.env.EVERSHOP_CLI || 'node_modules/@evershop/evershop/dist/bin/evershop.js';
const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_PASSWORD: password, DB_NAME: database } = process.env;
const db = new pg.Client({ host, port, user, password, database });
await db.connect();
const rows = async (sql, args) => (await db.query(sql, args)).rows;

const [{ n: own }] = await rows(
  `select count(*)::int n from product where sku not like 'SAI-%' and sku not like 'CLOUD-%'`
);
if (own && !process.argv.includes('--force')) {
  console.error(
    `This store already has ${own} products of its own, so nothing was added.\nTo add the sample products next to them: node sample-shoe-store.mjs --force`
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

const [{ n: made }] = await rows(`select count(*)::int n from product where sku like 'SAI-%'`);
if (!made) throw new Error('No sample product was created. See the messages above.');

await db.query('begin');
const setting = (name, value) =>
  db.query(`insert into setting (name, value, is_json) values ($1, $2, false) on conflict (name) do nothing`, [
    name,
    value
  ]);
mkdirSync('media/sai', { recursive: true });
if (!existsSync('media/sai/logo.png')) copyFileSync(`themes/${THEME}/public/sample/logo.png`, 'media/sai/logo.png');
const { rowCount: newLogo } = await setting('logo', '/assets/sai/logo.png');
if (newLogo) {
  await setting('logoWidth', '820');
  await setting('logoHeight', '280');
}
await setting('storeName', 'SẢI');
await setting('storeDescription', 'Giày chạy bộ, giày phố, giày bóng rổ và giày địa hình.');
await setting('storeCountry', 'VN');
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
await db.query('commit');
await db.end();
console.log(`Done: ${made} sample SKUs (every size and colour counts as one).\nNow run: docker compose restart app`);
