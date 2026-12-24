// The files of the build, read from memory. Uploads do not come here: they go to R2.
import { Readable } from 'node:stream';
import { names, text } from '../../.gen/files.mjs';
const all = new Set([...names, ...Object.keys(text)]),
  dirs = new Map([['/app', new Map()]]);
for (const f of all) {
  const parts = f.split('/').slice(1);
  let at = '';
  parts.forEach((p, i) => {
    const up = at || '/';
    at += '/' + p;
    if (!dirs.has(up)) dirs.set(up, new Map());
    dirs.get(up).set(p, i < parts.length - 1);
    if (i < parts.length - 1 && !dirs.has(at)) dirs.set(at, new Map());
  });
}
const norm = p => {
  let s = String(p?.href ?? p).replace(/^file:\/\//, '');
  try {
    s = p?.href ? decodeURIComponent(s) : s;
  } catch {
    /* keep */
  }
  s = s.replace(/^\/bundle(?=\/|$)/, '');
  if (!/^\/app(\/|$)/.test(s)) s = '/app/' + s;
  const out = [];
  for (const x of s.split('/')) x === '..' ? out.pop() : x && x !== '.' && out.push(x);
  return '/' + out.join('/');
};
const no = (p, code = 'ENOENT') => Object.assign(new Error(`${code}: ${p} is not available in a Worker`), { code });
export const existsSync = p => {
  const s = norm(p);
  return all.has(s) || dirs.has(s);
};
export const readFileSync = (p, o) => {
  const s = norm(p);
  if (!(s in text)) throw no(s);
  return o ? text[s] : Buffer.from(text[s]);
};
const kind = (name, dir) => ({ name, isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false });
export const readdirSync = (p, o) => {
  const d = dirs.get(norm(p));
  if (!d) throw no(norm(p));
  return [...d].map(([n, dir]) => (o?.withFileTypes ? kind(n, dir) : n));
};
export const statSync = p => {
  const s = norm(p);
  if (dirs.has(s)) return { ...kind(s, true), size: 0, mtime: new Date(0), mtimeMs: 0 };
  if (all.has(s)) return { ...kind(s, false), size: text[s]?.length ?? 0, mtime: new Date(0), mtimeMs: 0 };
  throw no(s);
};
export const lstatSync = statSync,
  realpathSync = norm;
export const accessSync = p => {
  if (!existsSync(p)) throw no(norm(p));
};
const refuse = name => p => {
  throw no(`${name} ${p}`, 'EROFS');
};
export const writeFileSync = refuse('write'),
  mkdirSync = refuse('mkdir'),
  unlinkSync = refuse('unlink'),
  renameSync = refuse('rename'),
  rmSync = refuse('rm'),
  createWriteStream = refuse('write'),
  copyFileSync = refuse('copy');
export const createReadStream = p => Readable.from([readFileSync(p)]);
export const constants = { F_OK: 0, R_OK: 4, W_OK: 2 };
const later =
  f =>
  async (...a) =>
    f(...a);
export const promises = {
  readFile: later(readFileSync),
  readdir: later(readdirSync),
  stat: later(statSync),
  lstat: later(statSync),
  access: later(accessSync),
  writeFile: later(writeFileSync),
  mkdir: later(mkdirSync),
  unlink: later(unlinkSync),
  rename: later(renameSync),
  rm: later(rmSync),
  copyFile: later(copyFileSync),
  realpath: later(norm)
};
export default {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  lstatSync,
  realpathSync,
  accessSync,
  writeFileSync,
  mkdirSync,
  unlinkSync,
  renameSync,
  rmSync,
  createReadStream,
  createWriteStream,
  copyFileSync,
  constants,
  promises
};
