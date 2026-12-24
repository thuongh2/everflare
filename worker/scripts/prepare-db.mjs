// Run once for a database the Worker will use, with the DIRECT address (for Neon: the one without "-pooler"):
//   DATABASE_URL=postgres://... node scripts/prepare-db.mjs
// The machine version sets the time zone on each connection. Behind a transaction pooler that is lost, so it is stored on the database.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import pg from 'pg';
const url = process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL to the direct address of the database');
if (/-pooler\./.test(url)) throw new Error('This is the pooled address. Use the direct one here (without "-pooler").');
const app = path.resolve(process.env.APP_DIR ?? 'app');
const zone = JSON.parse(readFileSync(path.join(app, 'config/default.json'), 'utf8')).shop?.timezone ?? 'UTC';
const c = new pg.Client({ connectionString: url });
await c.connect();
try {
  const {
    rows: [t]
  } = await c.query(`SELECT to_regclass('public.migration') IS NOT NULL AS ok, current_database() AS db`);
  if (!t.ok)
    throw new Error(
      'This database has no store yet. Start the machine version once with this database first (see README).'
    );
  await c.query(`ALTER DATABASE ${c.escapeIdentifier(t.db)} SET timezone TO ${c.escapeLiteral(zone)}`);
  console.log(`Time zone of ${t.db}: ${zone}. New connections use it.`);
} finally {
  await c.end();
}
