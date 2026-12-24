// Copies uploaded files into R2:  node scripts/media-to-r2.mjs <media folder> [--remote]
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
const [dir, where = '--local'] = process.argv.slice(2);
if (!dir || !['--local', '--remote'].includes(where))
  throw new Error('Usage: node scripts/media-to-r2.mjs <media folder> [--remote]');
const TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2'
};
const groups = {};
for (const f of readdirSync(dir, { recursive: true })) {
  const full = path.join(dir, f);
  if (statSync(full).isFile())
    (groups[TYPES[path.extname(f).toLowerCase()] ?? 'application/octet-stream'] ??= []).push({
      key: f.split(path.sep).join('/'),
      file: path.resolve(full)
    });
}
for (const [type, list] of Object.entries(groups)) {
  const file = path.resolve('.gen', `r2-${type.replace(/\W/g, '-')}.json`);
  writeFileSync(file, JSON.stringify(list));
  const r = spawnSync(
    'npx',
    [
      'wrangler',
      'r2',
      'bulk',
      'put',
      process.env.R2_BUCKET ?? 'evershop-media',
      '--filename',
      file,
      '--content-type',
      type,
      where,
      '--force'
    ],
    { stdio: 'inherit' }
  );
  if (r.status) process.exit(r.status);
}
