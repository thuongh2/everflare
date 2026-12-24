// Install EverShop's tables, this extension's tables and the first admin into the database named by DB_NAME.
// Safe to run again: finished migrations are skipped.
import path from 'node:path';
import { commit, startTransaction } from '@evershop/postgres-query-builder';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.dirname(createRequire(import.meta.url).resolve('@evershop/evershop/package.json'));
const core = file => import(pathToFileURL(path.join(root, 'dist', file)));

export async function installDatabase({ email, password }) {
  const { pool } = await core('lib/postgres/connection.js');
  const { migrate } = await core('bin/lib/bootstrap/migrate.js');
  const { getCoreModules } = await core('bin/lib/loadModules.js');
  const { getConfig } = await core('lib/util/getConfig.js');
  // Other extensions switched on in config/default.json may have tables of their own, and these may point to ours.
  const others = getConfig('system.extensions', [])
    .filter(e => e.enabled && e.name !== 'vn-saas')
    .map(e => ({ name: e.name, path: path.resolve(e.resolve, 'dist') }));
  const { hashPassword } = await core('lib/util/passwordHelper.js');
  await pool.query(`CREATE TABLE IF NOT EXISTS "admin_user" (
    "admin_user_id" INT GENERATED ALWAYS AS IDENTITY (START WITH 1 INCREMENT BY 1) PRIMARY KEY,
    "uuid" UUID NOT NULL DEFAULT gen_random_uuid (), "status" boolean NOT NULL DEFAULT TRUE,
    "email" varchar NOT NULL, "password" varchar NOT NULL, "full_name" varchar DEFAULT NULL,
    "created_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ADMIN_USER_EMAIL_UNIQUE" UNIQUE ("email"), CONSTRAINT "ADMIN_USER_UUID_UNIQUE" UNIQUE ("uuid"))`);
  // One connection and one transaction, as EverShop's own installer does.
  const connection = await pool.connect();
  await startTransaction(connection);
  await migrate(
    [...getCoreModules(), { name: 'vn-saas', path: fileURLToPath(new URL('../dist', import.meta.url)) }, ...others],
    connection
  );
  await commit(connection);
  const { rows } = await pool.query(`SELECT 1 FROM migration WHERE module = 'vn-saas'`);
  if (!rows.length) throw new Error('The vn-saas migration did not run');
  // Only for a new store: an existing admin and password are never touched.
  const added = await pool.query(
    'INSERT INTO admin_user (email, password, full_name) SELECT $1, $2, $3 WHERE NOT EXISTS (SELECT 1 FROM admin_user)',
    [email.toLowerCase(), hashPassword(password), 'Admin']
  );
  return { adminCreated: added.rowCount === 1 };
}
