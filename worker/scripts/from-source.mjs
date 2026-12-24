// Builds the store without Docker, with the same steps as docker/vn-saas/Dockerfile, then turns it into the Worker.
// Used by the "Deploy to Cloudflare" button, whose build machine has no Docker.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
const ROOT = path.resolve(import.meta.dirname, '../..'),
  APP = path.join(tmpdir(), 'evershop-app'),
  DOCKER = path.join(ROOT, 'docker/vn-saas');
// Not inside the repository: Tailwind reads .gitignore, and then takes far more styles into every page.
const theme = process.env.STORE_THEME || 'sai';
const VERSION = readFileSync(path.join(DOCKER, 'Dockerfile'), 'utf8').match(/ARG EVERSHOP_VERSION=(\S+)/)[1];
const { NODE_ENV, ...env } = process.env; // "production" would leave out what the build needs
const run = (command, ...args) => {
  const r = spawnSync(command, args, { cwd: APP, stdio: 'inherit', env });
  if (r.status) {
    console.error(`Failed: ${command} ${args.join(' ')}`);
    process.exit(1);
  }
};
const copy = (from, to) =>
  cpSync(from, path.join(APP, to), { recursive: true, filter: f => !/[\\/](node_modules|dist|tests)$/.test(f) });

rmSync(APP, { recursive: true, force: true });
mkdirSync(path.join(APP, 'config'), { recursive: true });
for (const d of ['media', 'data', 'public']) mkdirSync(path.join(APP, d));
copy(path.join(DOCKER, 'package.json'), 'package.json');
run('npm', 'install', `@evershop/evershop@${VERSION}`, '--save-exact', '--no-audit', '--no-fund');
writeFileSync(
  path.join(APP, 'config/default.json'),
  readFileSync(path.join(DOCKER, 'config.json'), 'utf8').replace('"theme": "sai"', `"theme": "${theme}"`)
);
copy(path.join(DOCKER, 'translations'), 'translations');
copy(path.join(ROOT, 'extensions/vn-saas'), 'extensions/vn-saas');
copy(path.join(ROOT, 'themes', theme), `themes/${theme}`);
copy(path.join(ROOT, 'landing'), 'landing');
run('node', 'extensions/vn-saas/scripts/build.mjs');
run('node', 'extensions/vn-saas/scripts/build.mjs', `themes/${theme}`);
run('npm', 'run', 'build');
const packed = spawnSync('node', ['build.mjs'], {
  cwd: path.join(ROOT, 'worker'),
  stdio: 'inherit',
  env: { ...process.env, APP_DIR: APP }
});
process.exit(packed.status ?? 1);
