import { code, lazyText } from '../.gen/modules.mjs';
import { text } from '../.gen/files.mjs';
const toPath = u =>
  decodeURIComponent(
    String(u)
      .replace(/^file:\/\//, '')
      .split('?')[0]
  );
globalThis.__has = p => p in code;
globalThis.__load = u => {
  const p = toPath(u),
    f = code[p];
  return f ? f() : Promise.reject(new Error(`${p} is not part of this Worker. Build it again.`));
};
/** Brings texts that are loaded late into the file list, so the store can read them the usual way. */
globalThis.__need = paths =>
  Promise.all(
    paths
      .filter(p => !(p in text) && lazyText[p])
      .map(async p => {
        text[p] = (await lazyText[p]()).default;
      })
  );
