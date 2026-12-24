// Runs before every deploy:  node scripts/ready.mjs [staging]. Stops when something would go live half finished.
import { existsSync, statSync } from 'node:fs';
import { unstable_readConfig as read } from 'wrangler';
const env = process.argv[2],
  c = read({ config: 'wrangler.jsonc', env }),
  wrong = [];
const home = c.vars?.EVERSHOP_HOME_URL ?? '',
  id = c.hyperdrive?.[0]?.id ?? '';
if (!/^https:\/\/[^/]+$/.test(home) || /your-store\.example|YOUR_SUBDOMAIN/.test(home))
  wrong.push('vars.EVERSHOP_HOME_URL: write the real address, https:// and no / at the end');
if (!/^[0-9a-f]{32}$/.test(id)) wrong.push('hyperdrive.id: write the id that "wrangler hyperdrive create" printed');
if (!env) {
  const domains = (c.routes ?? []).map(r => r.pattern ?? r);
  if (!domains.length || domains.some(d => d.includes('your-store.example'))) wrong.push('routes: write your domain');
  else if (home && !domains.includes(new URL(home).host))
    wrong.push(`routes: ${domains.join(', ')} is not the address in EVERSHOP_HOME_URL`);
  if (c.workers_dev !== false) wrong.push('workers_dev must be false, or the store also opens on a second address');
}
if (!existsSync('dist/worker.mjs')) wrong.push('dist/: run "npm run build" first');
else if (
  existsSync('app/.evershop/build') &&
  statSync('app/.evershop/build').mtimeMs > statSync('dist/worker.mjs').mtimeMs
)
  wrong.push('dist/ is older than app/: run "npm run build" again');
if (wrong.length) {
  console.error(`Not deployed (${env ?? 'real store'}):\n- ${wrong.join('\n- ')}`);
  process.exit(1);
}
console.log(`Ready: ${home}`);
