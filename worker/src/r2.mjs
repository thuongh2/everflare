// EverShop's file storage, kept in the R2 bucket bound as MEDIA.
import { here } from './scope.mjs';
const clean = p =>
  String(p ?? '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/{2,}/g, '/');
const bucket = () => here().env.MEDIA;
const url = key => '/assets/' + key.split('/').map(encodeURIComponent).join('/');
const KEEP = '.folder';
export const r2 = {
  fileUploader: {
    upload: (files, to) =>
      Promise.all(
        files.map(async f => {
          const key = clean(`${to}/${f.filename}`);
          await bucket().put(key, f.buffer, { httpMetadata: { contentType: f.mimetype } });
          return { name: f.filename, mimetype: f.mimetype, size: f.size, url: url(key) };
        })
      )
  },
  fileDeleter: { delete: p => bucket().delete(clean(p)) },
  folderCreator: {
    create: async p => {
      await bucket().put(`${clean(p)}/${KEEP}`, '');
      return clean(p);
    }
  },
  fileRenamer: {
    rename: async (from, to) => {
      const b = bucket(),
        a = await b.get(clean(from));
      if (!a) throw new Error('Requested path does not exist');
      if (await b.head(clean(to))) throw new Error('A file with that name already exists');
      await b.put(clean(to), a.body, { httpMetadata: a.httpMetadata });
      await b.delete(clean(from));
    }
  },
  fileBrowser: {
    list: async (p, { limit = 100, cursor, prefix = '' } = {}) => {
      const base = clean(p) ? clean(p) + '/' : '',
        page = await bucket().list({ prefix: base + prefix, delimiter: '/', limit, cursor, include: ['httpMetadata'] });
      return {
        folders: page.delimitedPrefixes.map(d => d.slice(base.length, -1)),
        files: page.objects
          .filter(o => !o.key.endsWith('/' + KEEP))
          .map(o => ({
            name: o.key.slice(base.length),
            url: url(o.key),
            size: o.size,
            mimetype: o.httpMetadata?.contentType,
            lastModified: o.uploaded
          })),
        ...(page.truncated ? { nextCursor: page.cursor } : {})
      };
    }
  }
};
/** The sitemap files and what was in the last run. Kept outside the names an upload can get. */
const SITEMAP = '.store/sitemap/';
r2.sitemapStorage = {
  writeFiles: files =>
    Promise.all(
      files.map(f => bucket().put(SITEMAP + f.name, f.content, { httpMetadata: { contentType: 'application/xml' } }))
    ),
  readFile: async name => {
    const o = await bucket().get(SITEMAP + name);
    return o ? Buffer.from(await o.arrayBuffer()) : null;
  },
  fileExists: async name => Boolean(await bucket().head(SITEMAP + name)),
  readMeta: async () => (await bucket().get(SITEMAP + 'meta.json'))?.json() ?? null,
  writeMeta: meta => bucket().put(SITEMAP + 'meta.json', JSON.stringify(meta)),
  pruneOrphans: async keep => {
    const { objects } = await bucket().list({ prefix: SITEMAP });
    await Promise.all(
      objects
        .map(o => o.key.slice(SITEMAP.length))
        .filter(n => n.endsWith('.xml') && !keep.includes(n))
        .map(n => bucket().delete(SITEMAP + n))
    );
  }
};
/** /assets/... that is not part of the build: an uploaded file. */
export async function serve(request, env, key) {
  if (key.startsWith('.store/') || key.includes('..')) return null;
  const o = await env.MEDIA.get(key, { onlyIf: request.headers, range: request.headers });
  if (!o) return null;
  const h = new Headers({
    etag: o.httpEtag,
    'cache-control': 'public, max-age=86400',
    'x-content-type-options': 'nosniff'
  });
  o.writeHttpMetadata(h);
  // A picture format that can carry script is never run on the store's address.
  if (/svg|html|xml/.test(h.get('content-type') ?? ''))
    h.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  if (!o.body) return new Response(null, { status: 304, headers: h });
  if (o.range && request.headers.has('range')) {
    const { offset = 0, length = o.size - offset } = o.range;
    h.set('content-range', `bytes ${offset}-${offset + length - 1}/${o.size}`);
    return new Response(o.body, { status: 206, headers: h });
  }
  return new Response(o.body, { headers: h });
}
