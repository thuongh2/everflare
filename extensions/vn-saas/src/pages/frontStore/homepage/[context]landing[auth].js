import { readFileSync } from 'node:fs';
import path from 'node:path';

// Made from the folder landing/ by scripts/build.mjs. Missing when only the extension is installed.
const read = () => {
  try {
    return readFileSync(path.resolve(import.meta.dirname, '../../../landing.html'), 'utf8');
  } catch {
    return null;
  }
};
let page;

/** HOME_PAGE=everflare: the home page introduces Everflare instead of showing the shop. */
export default (request, response, next) => {
  if (process.env.HOME_PAGE !== 'everflare') return next();
  page ??= read();
  if (!page) return next();
  request.session = null; // a page to read only: no session, so no cookie
  response.status(200).type('html').send(page);
};
