// Makes themes/<theme>/store.sql again, after the sample products or the tables changed. The Worker loads that file into a new store.
//   1. a new store:       ADMIN_PASSWORD=a-long-password docker compose -p sample up -d --wait
//   2. the sample:        docker compose -p sample exec app node sample-shoe-store.mjs   (then restart app and wait a minute)
//   3. this script:       node worker/scripts/sample-sql.mjs sample sai
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [project = 'sample', theme = 'sai'] = process.argv.slice(2);
// Only what the sample adds. Nothing about people, sign-ins, keys or events.
const TABLES = [
  'attribute',
  'attribute_group',
  'attribute_group_link',
  'attribute_option',
  'category',
  'category_description',
  'cms_page',
  'cms_page_description',
  'collection',
  'core_shipping_method',
  'core_shipping_method_rate',
  'package',
  'product',
  'product_attribute_value_index',
  'product_collection',
  'product_description',
  'product_image',
  'product_inventory',
  'setting',
  'shipping_zone',
  'shipping_zone_country',
  'shipping_zone_provider',
  'theme_install_log',
  'theme_install_state',
  'url_rewrite',
  'variant_group',
  'widget_instance',
  'widget_placement'
];
const raw = execFileSync(
  'docker',
  [
    'compose',
    '-p',
    project,
    'exec',
    '-T',
    '-e',
    `PGPASSWORD=${process.env.DB_PASSWORD ?? 'postgres'}`,
    'database',
    'pg_dump',
    '-w',
    '-U',
    'postgres',
    '--data-only',
    '--column-inserts',
    '--rows-per-insert=200',
    '--on-conflict-do-nothing',
    ...TABLES.flatMap(t => ['-t', `public.${t}`]),
    'postgres'
  ],
  { encoding: 'utf8', maxBuffer: 1e9, stdio: ['ignore', 'pipe', 'inherit'] }
);
const data = raw
  .split('\n')
  .filter(l => !/^(--|SET |\\|$)|^SELECT pg_catalog\.set_config/.test(l))
  .join('\n')
  // The pictures of the theme are part of the Worker already, so no copies in R2 are needed.
  .replace(
    /\/assets\/(?:catalog\/\d+\/\d+|theme\/[\w-]+\/sample|sai)\/([\w.-]+\.(?:jpe?g|png|webp|svg))/g,
    '/assets/sample/$1'
  );
const pictures = [...new Set([...data.matchAll(/\/assets\/sample\/([\w.-]+)/g)].map(m => m[1]))],
  lost = pictures.filter(p => !existsSync(`themes/${theme}/public/sample/${p}`));
if (lost.length) throw new Error(`Not in themes/${theme}/public/sample: ${lost.join(', ')}`);
const named = TABLES.map(t => `public."${t}"`);
writeFileSync(
  `themes/${theme}/store.sql`,
  `-- Made by worker/scripts/sample-sql.mjs. Do not edit.\n${named.map(t => `ALTER TABLE ${t} DISABLE TRIGGER USER;`).join('\n')}\n${data}\n${named.map(t => `ALTER TABLE ${t} ENABLE TRIGGER USER;`).join('\n')}\n`
);
console.log(
  `themes/${theme}/store.sql: ${(readFileSync(`themes/${theme}/store.sql`).length / 1024).toFixed()} KB, ${pictures.length} pictures`
);
