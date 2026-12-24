// Create one isolated store: its own database, its own admin and its own secrets.
// Run from the project root, with DB_HOST, DB_PORT, DB_USER and DB_PASSWORD of a role that may create databases:
//   ADMIN_PASSWORD='...' node extensions/vn-saas/scripts/create-tenant.mjs <name> <admin-email> <home-url> <port>
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [name, email, homeUrl, port] = process.argv.slice(2);
const password = process.env.ADMIN_PASSWORD ?? '';
const stop = message => {
  console.error(message);
  process.exit(1);
};
if (!/^[a-z][a-z0-9_]{1,30}$/.test(name ?? '')) stop('name: 2-31 characters, a-z, 0-9 and _, starting with a letter');
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '')) stop('admin-email is not valid');
if (!/^https?:\/\/[^\s/]+$/.test(homeUrl ?? '')) stop('home-url must look like https://shop.example.vn');
if (!/^\d{2,5}$/.test(port ?? '')) stop('port must be a number');
if (password.length < 12) stop('Set ADMIN_PASSWORD (12 characters or more)');
const envFile = path.resolve('tenants', `${name}.env`);
if (existsSync(envFile)) stop(`${envFile} already exists`);

const { default: pg } = await import('pg');
const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD } = process.env;
const database = `shop_${name}`;
const server = new pg.Client({
  host: DB_HOST,
  port: DB_PORT,
  user: DB_USER,
  password: DB_PASSWORD,
  database: 'postgres'
});
await server.connect();
await server.query(`CREATE DATABASE ${database}`); // the name was checked above
await server.end();

process.env.DB_NAME = database;
const { installDatabase } = await import('./install-database.mjs');
await installDatabase({ email, password });
const random = () => randomBytes(32).toString('hex');
mkdirSync(path.dirname(envFile), { recursive: true, mode: 0o700 });
writeFileSync(path.join(path.dirname(envFile), '.gitignore'), '*\n'); // secrets stay out of git
writeFileSync(
  envFile,
  `${Object.entries({
    DB_HOST,
    DB_PORT,
    DB_USER,
    DB_PASSWORD,
    DB_NAME: database,
    PORT: port,
    EVERSHOP_HOME_URL: homeUrl,
    JWT_ADMIN_SECRET: random(),
    JWT_ADMIN_REFRESH_SECRET: random(),
    JWT_CUSTOMER_SECRET: random(),
    JWT_CUSTOMER_REFRESH_SECRET: random(),
    CART_RECOVERY_TOKEN_SECRET: random(),
    ORDER_TRACKING_TOKEN_SECRET: random(),
    PAYOS_CLIENT_ID: '',
    PAYOS_API_KEY: '',
    PAYOS_CHECKSUM_KEY: '',
    XINVOICE_APP_ID: '',
    XINVOICE_APP_SECRET: '',
    XINVOICE_SERIES: ''
  })
    .map(([k, v]) => `${k}=${JSON.stringify(v ?? '')}`)
    .join('\n')}\n`,
  { mode: 0o600 }
);
console.log(`Created database ${database}. Settings: ${envFile}`);
process.exit(0);
