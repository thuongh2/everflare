// Container start: load or create secrets, update the database, create the first admin, start EverShop.
import { fork, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';

// `depends_on` only helps the first `docker compose up`. After a Docker or computer restart the
// containers start in any order, so wait here until the database really answers.
const { DB_HOST: host, DB_PORT: port, DB_USER: user, DB_NAME: database } = process.env;
const NOT_READY = [
  'EAI_AGAIN',
  'ENOTFOUND',
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  '57P03'
];
for (let attempt = 1; ; attempt++) {
  const client = new pg.Client({
    host,
    port,
    user,
    database,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 5000,
    ...(['require', 'prefer', 'verify-ca', 'verify-full', 'no-verify'].includes(process.env.DB_SSLMODE)
      ? { ssl: { rejectUnauthorized: process.env.DB_SSLMODE !== 'no-verify' } }
      : {})
  });
  client.on('error', () => {});
  try {
    await client.connect();
    await client.end();
    break;
  } catch (e) {
    client.end().catch(() => {});
    if (e.code === '28P01') {
      console.error(
        'The database refused DB_PASSWORD. It keeps the password from its first start; use that one in .env.'
      );
      process.exit(1);
    }
    if (!NOT_READY.includes(e.code) && !/timeout/i.test(e.message)) throw e;
    if (attempt % 5 === 1) {
      console.log(
        `Waiting for the database at ${host}:${port} (${e.code ?? e.message}). If this continues, run: docker compose up -d && docker compose logs database`
      );
    }
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
}

const random = (bytes = 32) => randomBytes(bytes).toString('hex');
const file = 'data/secrets.json';
if (!existsSync(file)) {
  writeFileSync(
    file,
    JSON.stringify({
      cookie: random(),
      JWT_ADMIN_SECRET: random(),
      JWT_ADMIN_REFRESH_SECRET: random(),
      JWT_CUSTOMER_SECRET: random(),
      JWT_CUSTOMER_REFRESH_SECRET: random(),
      CART_RECOVERY_TOKEN_SECRET: random(),
      ORDER_TRACKING_TOKEN_SECRET: random()
    }),
    { mode: 0o600 }
  );
}
const { cookie, ...secrets } = JSON.parse(readFileSync(file, 'utf8'));
for (const [name, value] of Object.entries(secrets)) process.env[name] ||= value;
process.env.NODE_CONFIG = JSON.stringify({ system: { session: { cookieSecret: cookie } } });

const { ADMIN_EMAIL: email = 'admin@example.com', ADMIN_PASSWORD: chosen, ...env } = process.env;
if (chosen && chosen.length < 8) {
  console.error('ADMIN_PASSWORD must have at least 8 characters');
  process.exit(1);
}
const password = chosen || random(9);
const result = await new Promise(resolve => {
  const child = fork('setup.mjs', {
    env: { ...env, ADMIN_EMAIL: email, ADMIN_PASSWORD: password, ALLOW_CONFIG_MUTATIONS: 'true' }
  });
  child.on('message', resolve);
  child.on('exit', () => resolve(null));
});
if (!result) {
  console.error('Database setup failed. See the error above.');
  process.exit(1);
}
if (result.adminCreated)
  console.log(`\nFirst admin created: ${email}${chosen ? '' : ` / password: ${password}`}\nSign in at /admin\n`);
// Only prepares a database, for the Cloudflare Worker version.
if (env.SETUP_ONLY === 'true') {
  console.log('Database is ready.');
  process.exit(0);
}

// A practice store fills itself once.
const sample = ['nep', 'kip'].find(s => s === env.SAMPLE_STORE);
if (sample && !existsSync(`data/sample-${sample}.done`)) {
  const code = await new Promise(resolve => {
    spawn(process.execPath, [`sample-${sample}-store.mjs`], { stdio: 'inherit', env }).on('exit', resolve);
  });
  if (code === 0) writeFileSync(`data/sample-${sample}.done`, '');
  else console.error('Some sample data is missing. See the messages above.');
}

const store = spawn(process.execPath, ['node_modules/@evershop/evershop/dist/bin/evershop.js', 'start'], {
  stdio: 'inherit',
  env
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => store.kill(signal));
store.on('exit', code => process.exit(code ?? 1));
