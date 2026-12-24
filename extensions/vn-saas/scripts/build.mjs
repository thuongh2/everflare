// src -> dist: .jsx screens are compiled with the SWC that ships with EverShop, everything else is copied.
// Builds this extension, or the folder given as an argument: node extensions/vn-saas/scripts/build.mjs themes/sai
import { cpSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ? path.resolve(process.argv[2]) : fileURLToPath(new URL('..', import.meta.url));
const evershop = createRequire(import.meta.url).resolve('@evershop/evershop/package.json');
const { transformSync } = createRequire(evershop)('@swc/core');
const dist = path.join(root, 'dist');
rmSync(dist, { recursive: true, force: true });
cpSync(path.join(root, 'src'), dist, { recursive: true });
for (const file of readdirSync(dist, { recursive: true }).filter(f => f.endsWith('.jsx'))) {
  const full = path.join(dist, file);
  const { code } = transformSync(readFileSync(full, 'utf8'), {
    filename: file,
    swcrc: false,
    module: { type: 'es6' },
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, target: 'es2022', transform: { react: { runtime: 'classic' } } }
  });
  writeFileSync(full.replace(/x$/, ''), code);
  rmSync(full);
}
