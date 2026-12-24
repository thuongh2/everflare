import { names, text } from '../../.gen/files.mjs';
const pattern = g =>
  new RegExp(
    '^' +
      g
        .replace(/[.+^$()|[\]\\]/g, '\\$&')
        .replace(/\{([^}]+)\}/g, (_, x) => `(${x.replace(/,/g, '|')})`)
        .replace(/\*\*\//g, '\u0001')
        .replace(/\*/g, '[^/]*')
        .replace(/\u0001/g, '(.*/)?') +
      '$'
  );
const match = (globs, { ignoredExtensions = [] } = {}) => {
  const list = [globs].flat().map(pattern);
  return names.filter(n => list.some(r => r.test(n)) && !ignoredExtensions.some(e => n.endsWith(e)));
};
export const loadFilesSync = (g, o) => match(g, o).map(n => text[n]);
export const loadFiles = (g, o) =>
  Promise.all(
    match(g, o).map(async n => {
      const m = await o.requireMethod(n);
      return m.default ?? m;
    })
  );
