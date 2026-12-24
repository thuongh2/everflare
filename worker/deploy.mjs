// One command for a whole deploy:  node deploy.mjs staging | production
// Asks what it needs the first time and keeps it in .deploy/ (never in git). Safe to run again: it only creates what is missing.
// On GitHub (.github/workflows/deploy.yml) the same values come from the environment and nothing is asked.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import dns from 'node:dns/promises';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { parseEnv } from 'node:util';

const HERE = import.meta.dirname,
  ROOT = path.dirname(HERE),
  IMAGE = 'evershop-vn-saas:local',
  API = process.env.CLOUDFLARE_API_BASE_URL ?? 'https://api.cloudflare.com/client/v4';
const target = process.argv[2],
  live = target === 'production',
  auto = process.env.CI === 'true';
const KEYS = [
  'COOKIE_SECRET',
  'JWT_ADMIN_SECRET',
  'JWT_ADMIN_REFRESH_SECRET',
  'JWT_CUSTOMER_SECRET',
  'JWT_CUSTOMER_REFRESH_SECRET',
  'CART_RECOVERY_TOKEN_SECRET',
  'ORDER_TRACKING_TOKEN_SECRET'
];
const CONFIG = path.join(HERE, `wrangler.${target}.json`),
  SECRETS = path.join(HERE, `.secrets.${target}.json`),
  STATE = path.join(HERE, '.deploy', `${target}.json`),
  OUTPUT = path.join(HERE, '.deploy', `${target}.log`);
class Stop extends Error {}
const stop = message => {
  throw new Stop(message);
};
const sleep = ms =>
  new Promise(r => {
    setTimeout(r, ms);
  });
let n = 0;
const step = text => console.log(`\n[${++n}/8] ${text}`);

/** ---------- Running other programs ---------- */
function run(command, args, { env, cwd = HERE, quiet } = {}) {
  const r = spawnSync(command, args, {
    cwd,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
    encoding: 'utf8',
    maxBuffer: 1e9,
    env: { ...process.env, WRANGLER_HIDE_BANNER: 'true', WRANGLER_SEND_METRICS: 'false', ...env }
  });
  if (r.error?.code === 'ENOENT') stop(`Máy chưa có "${command}".`);
  return r;
}
const wrangler = (args, options) =>
  run(process.execPath, [path.join(HERE, 'node_modules/wrangler/bin/wrangler.js'), ...args], options);
const must = (r, message) => {
  if (r.status) stop(`${message}${r.stderr ? `\n${r.stderr.trim().split('\n').slice(-6).join('\n')}` : ''}`);
  return r;
};

/** ---------- Questions ---------- */
async function ask(question, { hidden, check = v => v.length > 0, wrong = 'Chưa đúng, thử lại.' } = {}) {
  if (auto || !process.stdin.isTTY) stop(`Thiếu giá trị: ${question}`);
  let mute = false;
  const output = new Writable({
    write(chunk, _, done) {
      if (!mute) process.stdout.write(chunk);
      done();
    }
  });
  const io = readline.createInterface({ input: process.stdin, output, terminal: true });
  try {
    for (;;) {
      const reply = io.question(`${question}: `);
      mute = Boolean(hidden);
      const v = (await reply).trim();
      mute = false;
      if (hidden) console.log('(đã nhận, không hiện ra)');
      if (check(v)) return v;
      console.log(wrong);
    }
  } finally {
    io.close();
  }
}

/** ---------- Cloudflare ---------- */
let token, account;
async function api(method, where, body) {
  const r = await fetch(`${API}${where}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000)
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 404) return null;
  if (!r.ok || data.success === false)
    stop(
      `Cloudflare từ chối (${method} ${where.split('?')[0].replace(account ?? '-', '<account>')}): ${data.errors?.map(e => `${e.message} [${e.code}]`).join(', ') || r.status}`
    );
  return data.result;
}
async function signIn() {
  if (!process.env.CLOUDFLARE_API_TOKEN && wrangler(['whoami', '--json'], { quiet: true }).status) {
    if (auto) stop('Thiếu CLOUDFLARE_API_TOKEN.');
    console.log('Trình duyệt sẽ mở ra để bạn đăng nhập Cloudflare.');
    must(wrangler(['login']), 'Chưa đăng nhập được Cloudflare.');
  }
  token =
    process.env.CLOUDFLARE_API_TOKEN ??
    JSON.parse(
      must(wrangler(['auth', 'token', '--json'], { quiet: true }), 'Không đọc được phiên đăng nhập Cloudflare.').stdout
    ).token;
  account = process.env.CLOUDFLARE_ACCOUNT_ID ?? state.account;
  if (!account) {
    const list = (await api('GET', '/accounts?per_page=50')) ?? [];
    if (!list.length) stop('Tài khoản này chưa có Cloudflare account nào.');
    if (list.length === 1) account = list[0].id;
    else {
      list.forEach((a, i) => console.log(`  ${i + 1}. ${a.name}`));
      account = list[Number(await ask('Dùng tài khoản số mấy', { check: v => list[Number(v) - 1] })) - 1].id;
    }
  }
  process.env.CLOUDFLARE_ACCOUNT_ID = account;
}

/** ---------- What is kept between runs ---------- */
let state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
function save(more) {
  state = { ...state, ...more };
  if (auto) return;
  mkdirSync(path.dirname(STATE), { recursive: true, mode: 0o700 });
  writeFileSync(STATE, JSON.stringify(state, null, 2), { mode: 0o600 });
}
function database(text) {
  let u;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (!/^postgres(ql)?:$/.test(u.protocol) || !u.username || !u.password || u.pathname.length < 2) return null;
  u.hostname = u.hostname.replace('-pooler.', '.'); // The pooled address of Neon cannot create tables, and Hyperdrive is a pool itself.
  return {
    url: u.href,
    host: u.hostname,
    port: Number(u.port || 5432),
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    name: decodeURIComponent(u.pathname.slice(1)),
    ssl: u.searchParams.get('sslmode') ?? 'require'
  };
}

async function main() {
  if (!['staging', 'production'].includes(target))
    stop('Dùng: node deploy.mjs staging   hoặc   node deploy.mjs production');
  if (Number(process.versions.node.split('.')[0]) < 22) stop('Cần Node.js 22 trở lên: https://nodejs.org');
  console.log(live ? 'ĐƯA LÊN BẢN THẬT' : 'ĐƯA LÊN BẢN THỬ');

  step('Kiểm tra máy');
  if (run('docker', ['info'], { quiet: true }).status)
    stop('Docker chưa chạy. Mở Docker Desktop, đợi nó sẵn sàng rồi bấm lại.');
  if (
    !existsSync(path.join(HERE, 'node_modules/wrangler')) ||
    statSync(path.join(HERE, 'package-lock.json')).mtimeMs > statSync(path.join(HERE, 'node_modules')).mtimeMs
  )
    must(run('npm', ['ci', '--no-audit', '--no-fund']), 'Không cài được công cụ.');

  step('Đăng nhập Cloudflare');
  await signIn();
  save({ account });

  step('Thông tin của bản này');
  const db =
    database(
      process.env.DATABASE_URL ??
        state.databaseUrl ??
        (await ask(`Địa chỉ database Neon của ${live ? 'bản thật' : 'bản thử'} (postgresql://...)`, {
          hidden: true,
          check: database,
          wrong: 'Chưa đúng dạng postgresql://user:matkhau@may/ten-database'
        }))
    ) ?? stop('DATABASE_URL không đúng dạng postgresql://user:matkhau@may/ten-database');
  save({ databaseUrl: db.url });
  const other = path.join(HERE, '.deploy', live ? 'staging.json' : 'production.json');
  if (existsSync(other) && JSON.parse(readFileSync(other, 'utf8')).databaseUrl === db.url)
    stop('Bản thử và bản thật đang dùng chung một database. Mỗi bản cần một database riêng.');
  const { experimental_readRawConfig: readRaw } = await import('wrangler');
  const { env: stages, ...base } = readRaw({ config: path.join(HERE, 'wrangler.jsonc') }).rawConfig;
  const config = live ? base : { ...base, ...stages.staging, name: `${base.name}-staging` };
  let home;
  if (live) {
    const domain = (
      process.env.STORE_DOMAIN ||
      state.domain ||
      (await ask('Tên miền của cửa hàng, ví dụ shop.vn', {
        check: v => /^([a-z0-9-]+\.)+[a-z]{2,}$/.test(v),
        wrong: 'Chỉ ghi tên miền, không có https://'
      }))
    ).toLowerCase();
    const parts = domain.split('.');
    let zone;
    for (let i = 0; i < parts.length - 1 && !zone; i++)
      [zone] = (await api('GET', `/zones?name=${parts.slice(i).join('.')}`)) ?? [];
    if (!zone)
      stop(
        `${domain} chưa có trong tài khoản Cloudflare này. Vào dash.cloudflare.com, thêm tên miền (Add a domain), đợi trạng thái Active rồi bấm lại.`
      );
    if (zone.status !== 'active')
      stop(
        `${zone.name} chưa hoạt động trên Cloudflare (${zone.status}). Đổi nameserver theo hướng dẫn của Cloudflare rồi bấm lại.`
      );
    // Wrangler, when nobody can answer it, replaces a DNS record that is already there. A running website must not vanish that way.
    const mine = ((await api('GET', `/accounts/${account}/workers/domains?hostname=${domain}`)) ?? []).some(
      d => d.hostname === domain && d.service === config.name
    );
    const points = mine
      ? []
      : (await Promise.all([dns.resolve4(domain), dns.resolve6(domain)].map(p => p.catch(() => [])))).flat();
    if (points.length && process.env.REPLACE_WEBSITE !== 'yes') {
      const warning = `${domain} đang trỏ tới một nơi khác (${points.slice(0, 2).join(', ')}). Đưa lên sẽ thay website hoặc dịch vụ đang chạy ở đó.`;
      if (auto) stop(`${warning} Nếu đúng ý, đặt variable REPLACE_WEBSITE=yes.`);
      console.log(warning);
      if ((await ask('Gõ thay để thay website đó, gõ khác để dừng')) !== 'thay') stop('Đã dừng, chưa có gì thay đổi.');
    }
    save({ domain });
    home = `https://${domain}`;
    config.routes = [{ pattern: domain, custom_domain: true }];
  } else {
    const sub =
      (await api('GET', `/accounts/${account}/workers/subdomain`))?.subdomain ??
      stop(
        'Tài khoản chưa có địa chỉ workers.dev. Mở mục Workers & Pages trên dash.cloudflare.com một lần để tạo, rồi bấm lại.'
      );
    home = `https://${config.name}.${sub}.workers.dev`;
  }
  // The same .env as Docker decides what the home page is.
  const envFile = path.join(ROOT, '.env');
  const page =
    process.env.HOME_PAGE ?? (existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')).HOME_PAGE : '') ?? '';
  config.vars = { ...config.vars, EVERSHOP_HOME_URL: home, ...(page && { HOME_PAGE: page }) };
  console.log(`Địa chỉ: ${home}`);
  console.log(`Trang chủ: ${page === 'everflare' ? 'trang giới thiệu Everflare' : 'cửa hàng'}`);
  const { default: pg } = await import('pg');
  const client = new pg.Client({
    connectionString: db.url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, ''),
    ssl: db.ssl === 'disable' ? false : { rejectUnauthorized: true },
    connectionTimeoutMillis: 20000
  });
  await client
    .connect()
    .catch(e =>
      stop(
        `Không vào được database: ${e.message}${auto ? '' : `\nNếu địa chỉ sai, xóa file ${path.relative(ROOT, STATE)} rồi bấm lại để nhập lại.`}`
      )
    );
  const {
    rows: [had]
  } = await client.query(
    `SELECT to_regclass('public.admin_user') IS NOT NULL AS store, current_setting('server_version_num')::int / 10000 AS version`
  );
  const admins = had.store ? (await client.query('SELECT count(*)::int AS n FROM admin_user')).rows[0].n : 0;
  await client.end();
  let admin = {};
  if (!admins) {
    console.log('Database chưa có cửa hàng, nên cần tạo tài khoản quản trị đầu tiên.');
    admin = {
      ADMIN_EMAIL: process.env.ADMIN_EMAIL || (await ask('Email quản trị', { check: v => /^\S+@\S+\.\S+$/.test(v) })),
      ADMIN_PASSWORD:
        process.env.ADMIN_PASSWORD ||
        (await ask('Mật khẩu quản trị (ít nhất 12 ký tự)', {
          hidden: true,
          check: v => v.length >= 12,
          wrong: 'Cần ít nhất 12 ký tự.'
        }))
    };
    if (admin.ADMIN_PASSWORD.length < 12) stop('ADMIN_PASSWORD cần ít nhất 12 ký tự.');
  }
  if (live && !auto && (await ask(`Đưa lên ${home} cho khách dùng thật. Gõ yes để tiếp tục`)) !== 'yes')
    stop('Đã dừng, chưa có gì thay đổi.');

  step('Build (lần đầu mất vài phút)');
  must(
    run('docker', ['build', '-f', 'docker/vn-saas/Dockerfile', '-t', IMAGE, '.'], { cwd: ROOT }),
    'Build không xong, xem lỗi ở trên.'
  );
  must(run(process.execPath, ['scripts/get-app.mjs', IMAGE]), 'Không lấy được bản build.');
  must(run(process.execPath, ['build.mjs']), 'Không đóng gói được cho Cloudflare.');

  step('Database');
  const inside = (process.env.DEPLOY_DOCKER_ARGS ?? '').split(' ').filter(Boolean);
  // Passwords go in through the environment, never as an argument that other programs on this computer can read.
  if (live && had.store && !auto && !process.argv.includes('--no-backup')) {
    const file = path.join(
      HERE,
      'backups',
      `production-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.dump`
    );
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const r = run(
      'docker',
      [
        'run',
        '--rm',
        ...inside,
        '-v',
        `${path.dirname(file)}:/backup`,
        '-e',
        'PGHOST',
        '-e',
        'PGPORT',
        '-e',
        'PGUSER',
        '-e',
        'PGPASSWORD',
        '-e',
        'PGDATABASE',
        '-e',
        'PGSSLMODE',
        `postgres:${had.version}`,
        'pg_dump',
        '-w',
        '-Fc',
        '-f',
        `/backup/${path.basename(file)}`
      ],
      {
        quiet: true,
        env: {
          PGHOST: db.host,
          PGPORT: String(db.port),
          PGUSER: db.user,
          PGPASSWORD: db.password,
          PGDATABASE: db.name,
          PGSSLMODE: db.ssl
        }
      }
    );
    must(r, 'Không sao lưu được database nên đã dừng, bản đang chạy không đổi.');
    console.log(`Đã sao lưu: ${path.relative(ROOT, file)} (có dữ liệu khách, giữ kín)`);
  }
  must(
    run(
      'docker',
      [
        'run',
        '--rm',
        ...inside,
        ...[
          'SETUP_ONLY',
          'DB_HOST',
          'DB_PORT',
          'DB_USER',
          'DB_PASSWORD',
          'DB_NAME',
          'DB_SSLMODE',
          'ADMIN_EMAIL',
          'ADMIN_PASSWORD'
        ].flatMap(k => ['-e', k]),
        IMAGE
      ],
      {
        env: {
          SETUP_ONLY: 'true',
          DB_HOST: db.host,
          DB_PORT: String(db.port),
          DB_USER: db.user,
          DB_PASSWORD: db.password,
          DB_NAME: db.name,
          DB_SSLMODE: db.ssl,
          ADMIN_EMAIL: 'admin@example.com',
          ADMIN_PASSWORD: randomBytes(16).toString('hex'),
          ...admin
        }
      }
    ),
    'Không cập nhật được database, bản đang chạy không đổi.'
  );
  must(
    run(process.execPath, ['scripts/prepare-db.mjs'], { env: { DATABASE_URL: db.url } }),
    'Không đặt được múi giờ cho database.'
  );

  step('Tài nguyên Cloudflare');
  const bucket = config.r2_buckets[0].bucket_name,
    buckets = `/accounts/${account}/r2/buckets`;
  if (!(await api('GET', `${buckets}/${bucket}`))) {
    await api('POST', buckets, { name: bucket, locationHint: 'apac' });
    console.log(`Đã tạo kho ảnh ${bucket}`);
  }
  const pools = `/accounts/${account}/hyperdrive/configs`,
    poolName = live ? 'evershop' : 'evershop-staging';
  const origin = {
    scheme: 'postgres',
    host: db.host,
    port: db.port,
    database: db.name,
    user: db.user,
    password: db.password
  };
  let pool = ((await api('GET', pools)) ?? []).find(p => p.name === poolName);
  // Always sent again: the password cannot be read back, so nobody can tell whether it changed.
  pool = pool
    ? await api('PATCH', `${pools}/${pool.id}`, { origin, caching: { disabled: true } })
    : await api('POST', pools, { name: poolName, origin, caching: { disabled: true } });
  config.hyperdrive = [{ binding: 'HYPERDRIVE', id: pool.id }];
  writeFileSync(CONFIG, JSON.stringify(config, null, 2));
  const names = new Set(
      ((await api('GET', `/accounts/${account}/workers/scripts/${config.name}/secrets`)) ?? []).map(s => s.name)
    ),
    missing = KEYS.filter(k => !names.has(k));

  step('Đưa lên');
  const running = () => {
    const r = wrangler(['deployments', 'list', '--json', '--config', CONFIG], { quiet: true });
    try {
      return r.status ? null : (JSON.parse(r.stdout).at(-1)?.versions?.[0]?.version_id ?? null);
    } catch {
      return null;
    }
  };
  const goBack = () =>
    must(
      wrangler(['rollback', before, '--yes', '--message', 'Bản mới không qua kiểm tra', '--config', CONFIG]),
      `KHÔNG quay lại được. Chạy tay: npx wrangler rollback --config ${path.basename(CONFIG)}`
    );
  const before = running();
  rmSync(OUTPUT, { force: true });
  mkdirSync(path.dirname(OUTPUT), { recursive: true });
  let sent;
  try {
    if (missing.length) {
      writeFileSync(
        SECRETS,
        JSON.stringify(Object.fromEntries(missing.map(k => [k, randomBytes(32).toString('hex')]))),
        { mode: 0o600 }
      );
      console.log(`Tạo ${missing.length} khóa bí mật mới`);
    }
    sent = wrangler(['deploy', '--config', CONFIG, ...(missing.length ? ['--secrets-file', SECRETS] : [])], {
      env: { WRANGLER_OUTPUT_FILE_PATH: OUTPUT }
    });
  } finally {
    rmSync(SECRETS, { force: true });
  }
  if (sent.status) {
    // Wrangler can also fail after the upload, for example while it connects the domain.
    const after = running();
    if (after === before) stop('Cloudflare không nhận bản này, bản đang chạy không đổi. Xem lỗi ở trên.');
    if (before) {
      goBack();
      stop('Đưa lên bị lỗi giữa chừng nên đã quay lại bản trước. Xem lỗi ở trên.');
    }
    stop('Mã nguồn đã lên nhưng bước nối địa chỉ bị lỗi. Xem lỗi ở trên, sửa rồi bấm lại.');
  }
  const version = existsSync(OUTPUT)
    ? readFileSync(OUTPUT, 'utf8')
        .trim()
        .split('\n')
        .map(l => JSON.parse(l))
        .find(l => l.type === 'deploy')?.version_id
    : undefined;

  step('Kiểm tra cửa hàng');
  const problem = await healthy(home, version, before ? 24 : 60);
  if (!problem) {
    console.log(`\nXONG. Cửa hàng: ${home}\n      Quản trị: ${home}/admin`);
    return;
  }
  if (!before)
    stop(
      `Đã đưa lên nhưng cửa hàng chưa trả lời đúng: ${problem}\nTên miền mới có thể cần vài phút. Mở ${home}/healthz để xem; nếu 10 phút sau vẫn lỗi, chạy: npx wrangler tail --config ${path.basename(CONFIG)}`
    );
  console.log(`Bản mới bị lỗi (${problem}). Đang quay lại bản trước...`);
  goBack();
  stop(`Đã quay lại bản trước, cửa hàng dùng bản cũ. Lỗi của bản mới: ${problem}`);
}

/** Null when the new version answers well; otherwise what was wrong at the last look. */
async function healthy(home, version, tries) {
  let problem;
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(Number(process.env.DEPLOY_WAIT_MS ?? 5000));
    problem = await (async () => {
      const get = where =>
        fetch(home + where, {
          redirect: 'manual',
          headers: { 'cache-control': 'no-cache' },
          signal: AbortSignal.timeout(20000)
        });
      const h = await get('/healthz'),
        d = await h.json().catch(() => ({}));
      if (version && d.version && d.version !== version) return 'bản mới chưa tới nơi';
      if (h.status !== 200)
        return `database ${d.database ? 'tốt' : 'không trả lời'}, việc chạy nền ${d.background ? 'tốt' : 'chưa chạy'} (${h.status})`;
      for (const page of ['/', '/admin/login']) {
        const r = await get(page);
        if (r.status !== 200) return `${page} trả ${r.status}`;
      }
      return null;
    })().catch(e => `không kết nối được (${e.cause?.code ?? e.name})`);
    if (!problem) return null;
    process.stdout.write('.');
  }
  return problem;
}

main().then(
  () => process.exit(0),
  e => {
    console.error(`\nDỪNG: ${e instanceof Stop ? e.message : e.stack}`);
    process.exit(1);
  }
);
