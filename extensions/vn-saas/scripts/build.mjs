// src -> dist: .jsx screens are compiled with the SWC that ships with EverShop, everything else is copied.
// Builds this extension, or the folder given as an argument: node extensions/vn-saas/scripts/build.mjs themes/sai
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

// The page about Everflare (HOME_PAGE=everflare). Its pictures and styles go to public/, which both Docker and the Worker serve.
const project = fileURLToPath(new URL('../../..', import.meta.url)),
  landing = path.join(project, 'landing');
if (!process.argv[2] && existsSync(landing) && existsSync(path.join(project, 'config'))) {
  const to = path.join(project, 'public/landing');
  rmSync(to, { recursive: true, force: true });
  cpSync(landing, to, { recursive: true, filter: f => !f.endsWith('.html') });
  const page = readFileSync(path.join(landing, 'index.html'), 'utf8');
  writeFileSync(path.join(dist, 'landing.html'), page.replace(/(href|src)="(?=assets\/|style\.css)/g, '$1="/landing/'));
}
