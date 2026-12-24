// Makes the tables, updates them after a new version, and adds the first admin. The same steps as
// extensions/vn-saas/scripts/install-database.mjs, but inside the Worker, so a store can start from the "Deploy to Cloudflare" button alone.
import pg from 'pg';
import { commit, rollback, startTransaction } from '@evershop/postgres-query-builder';
import { migrate } from '@core/bin/lib/bootstrap/migrate.js';
import { getConfig } from '@core/lib/util/getConfig.js';
import { hashPassword } from '@core/lib/util/passwordHelper.js';
import { direct } from './address.mjs';
import { modules } from './boot.mjs';

/** What a person can correct. `code` picks the text in setup.mjs; nothing else of the error is shown to visitors. */
export class SetupError extends Error {
  constructor(code, message = code) {
    super(message);
    this.code = code;
  }
}
const ADMIN = `CREATE TABLE IF NOT EXISTS "admin_user" (
  "admin_user_id" INT GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1) PRIMARY KEY,
  "uuid" UUID NOT NULL DEFAULT gen_random_uuid (), "status" boolean NOT NULL DEFAULT TRUE,
  "email" varchar NOT NULL, "password" varchar NOT NULL, "full_name" varchar DEFAULT NULL,
  "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ADMIN_USER_EMAIL_UNIQUE" UNIQUE ("email"), CONSTRAINT "ADMIN_USER_UUID_UNIQUE" UNIQUE ("uuid"))`;

export async function install(env) {
  const address = env.HYPERDRIVE?.connectionString ?? direct(env.DATABASE_URL);
  if (!address) throw new SetupError('no_database');
  let url;
  try {
    url = new URL(address);
  } catch {
    throw new SetupError('bad_address');
  }
  if (!/^postgres(ql)?:$/.test(url.protocol) || !url.username || url.pathname.length < 2)
    throw new SetupError('bad_address');
  const db = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 20000 });
  db.on('error', () => {});
  db.release = () => {}; // commit() and rollback() give a connection back to its pool; this one has none
  try {
    await db.connect();
  } catch (e) {
    throw new SetupError(/^28/.test(e.code ?? '') ? 'refused' : 'no_answer', e.message);
  }
  try {
    const zone = getConfig('shop.timezone', 'UTC'),
      {
        rows: [{ name }]
      } = await db.query('SELECT current_database() AS name');
    // Each request has a new connection, so the time zone is kept by the database itself.
    await db.query(`ALTER DATABASE ${db.escapeIdentifier(name)} SET timezone TO ${db.escapeLiteral(zone)}`);
    await db.query(`SET timezone TO ${db.escapeLiteral(zone)}`);
    await startTransaction(db);
    await db.query('SELECT pg_advisory_xact_lock(727274)');
    await db.query(ADMIN);
    const {
      rows: [{ n }]
    } = await db.query('SELECT count(*)::int AS n FROM admin_user');
    const email = env.ADMIN_EMAIL?.trim().toLowerCase() ?? '',
      password = env.ADMIN_PASSWORD ?? '';
    if (!n && !/^\S+@\S+\.\S+$/.test(email)) throw new SetupError('no_email');
    if (!n && password.length < 12) throw new SetupError('weak_password');
    // EverShop writes a failed step to the log and then ends the process. Here that must become an error.
    const exit = process.exit;
    process.exit = () => {
      throw new SetupError('failed', 'A step of the database update failed, see the log above');
    };
    try {
      await migrate(modules(), db);
    } finally {
      process.exit = exit;
    }
    if (!n)
      await db.query('INSERT INTO admin_user (email, password, full_name) VALUES ($1, $2, $3)', [
        email,
        hashPassword(password),
        'Admin'
      ]);
    // Only a store that was made a moment ago gets the sample, and only when asked for.
    const sample =
      !n && env.SAMPLE_DATA?.trim().toLowerCase() === 'yes' && (await import('../.gen/sample.mjs')).default;
    if (sample) await db.query(sample);
    await commit(db);
    return { created: !n };
  } catch (e) {
    await rollback(db).catch(() => {});
    throw e instanceof SetupError ? e : new SetupError('failed', e.message);
  } finally {
    await db.end().catch(() => {});
  }
}
