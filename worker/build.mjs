// Turns a built EverShop project (APP_DIR) into a Worker in dist/.
// The machine version finds its files by reading folders and importing paths while it runs. A Worker has no disk,
// so this script lists every file the store can ask for and hands the list to src/shims/fs.mjs and src/registry.mjs.
import { build, transformSync } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const HERE = import.meta.dirname;
const APP = path.resolve(process.env.APP_DIR ?? path.join(HERE, 'app'));
const CORE = path.join(APP, 'node_modules/@evershop/evershop/dist');
const OUT = path.join(HERE, 'dist');
if (!existsSync(path.join(APP, '.evershop/build')) || !existsSync(CORE))
  throw new Error(`No finished build in ${APP}. Set APP_DIR to the /app folder of the Docker image.`);
rmSync(OUT, { recursive: true, force: true });
rmSync(path.join(HERE, '.gen'), { recursive: true, force: true });
mkdirSync(path.join(HERE, '.gen'), { recursive: true });

const config = JSON.parse(readFileSync(path.join(APP, 'config/default.json'), 'utf8'));
const theme = config.system?.theme;
const extensions = (config.system?.extensions ?? []).filter(e => e.enabled).map(e => path.join(APP, e.resolve, 'dist'));
const virtual = file => '/app/' + path.relative(APP, file).split(path.sep).join('/');
const SKIP = /\/(tests|__tests__|node_modules)\/|\.d\.ts$|\.map$/;
const walk = dir =>
  readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const f = path.join(dir, e.name);
    return SKIP.test('/' + e.name + (e.isDirectory() ? '/' : '')) ? [] : e.isDirectory() ? walk(f) : [f];
  });

const names = [],
  text = {},
  lazy = [],
  code = [];
const roots = [path.join(CORE, 'modules'), ...extensions];
const NEVER = /\/components\/|\/pages\/.*\/[A-Z][^/]*\.js$/; // React parts: already inside the page bundles
const RUN =
  /\/(bootstrap\.js|services\/due\.js|services\/(buildSchema|getRequestSchema)\.js|subscribers\/[^/]+\/[^/]+\.js|migration\/[^/]+\.js|crons\/[^/]+\.js|graphql\/types\/.*\.resolvers\.js|(pages\/(admin|frontStore)\/[^/]+|pages\/global|api\/[^/]+)\/[^/]+\.js)$/;
for (const root of roots)
  for (const f of walk(root)) {
    names.push(virtual(f));
    if (/\.(json|graphql|html|csv)$/.test(f)) text[virtual(f)] = readFileSync(f, 'utf8');
    else if (f.endsWith('.js') && RUN.test(f) && !NEVER.test(f)) code.push(f);
  }
// Timed jobs may lie anywhere: take the files named where they are registered.
const all = roots.flatMap(walk).filter(f => f.endsWith('.js'));
for (const f of all) {
  const body = readFileSync(f, 'utf8');
  if (/registerJob\(/.test(body))
    for (const [, name] of body.matchAll(/['"`/]([\w-]+\.js)['"`]/g))
      for (const hit of all.filter(x => path.basename(x) === name && /\/(services|jobs|crons)\//.test(x)))
        if (!code.includes(hit)) code.push(hit);
}
for (const f of all) if (/\/import\/jobs\/[^/]+\.js$/.test(f) && !code.includes(f)) code.push(f);
for (const dir of ['translations', `themes/${theme}`])
  if (existsSync(path.join(APP, dir)))
    for (const f of walk(path.join(APP, dir))) {
      names.push(virtual(f));
      if (/\.(json|csv|html)$/.test(f) && !f.includes('/seed/')) text[virtual(f)] = readFileSync(f, 'utf8');
    }
// Page queries and styles are large and each page needs only its own, so they are separate modules, loaded when asked for.
const seen = new Map();
for (const f of walk(path.join(APP, '.evershop/build'))) {
  const v = virtual(f);
  if (/\/client\/index\.json$/.test(v)) {
    names.push(v);
    text[v] = readFileSync(f, 'utf8');
  } else if (/\/(client\/[^/]+\.css|server\/query\.graphql)$/.test(v)) {
    names.push(v);
    const body = readFileSync(f, 'utf8'),
      id = createHash('sha1').update(body).digest('hex').slice(0, 16);
    if (!seen.has(id)) {
      writeFileSync(path.join(HERE, '.gen', `t-${id}.mjs`), `export default ${JSON.stringify(body)};`);
      seen.set(id, 1);
    }
    lazy.push([v, `t-${id}.mjs`]);
  }
}
const sample = path.join(APP, 'themes', theme ?? '-', 'store.sql');
writeFileSync(
  path.join(HERE, '.gen/sample.mjs'),
  `export default ${JSON.stringify(existsSync(sample) ? readFileSync(sample, 'utf8') : '')};\n`
);
const bundles = ['frontStore', 'admin'].map(s => path.join(APP, '.evershop/build', s, 'server/index.js'));
writeFileSync(
  path.join(HERE, '.gen/files.mjs'),
  `export const names = ${JSON.stringify(names)};\nexport const text = ${JSON.stringify(text)};\nexport const config = ${JSON.stringify(config)};\nexport const schema = ${JSON.stringify(
    createHash('sha1')
      .update(
        code
          .filter(f => f.includes('/migration/'))
          .map(virtual)
          .sort()
          .join()
      )
      .digest('hex')
  )};\n`
);
writeFileSync(
  path.join(HERE, '.gen/modules.mjs'),
  `export const lazyText = {\n${lazy.map(([v, f]) => `${JSON.stringify(v)}: () => import('./${f}')`).join(',\n')}\n};\nexport const code = {\n${[...code, ...bundles].map(f => `${JSON.stringify(virtual(f))}: () => import(${JSON.stringify(f)})`).join(',\n')}\n};\n`
);

// Email templates: Handlebars builds functions from text, which Workers forbid. Build them here instead.
const Handlebars = createRequire(path.join(CORE, 'x.js'))('handlebars');
const mails = new Map();
const addMail = t => {
  try {
    mails.set(createHash('sha1').update(t).digest('hex'), Handlebars.precompile(t));
  } catch {
    /* text with braces that is no template */
  }
};
for (const [f, t] of Object.entries(text)) if (f.endsWith('.html') && t.includes('{{')) addMail(t);
for (const t of Object.values(await import(path.join(CORE, 'lib/mail/templates/index.js'))))
  if (typeof t === 'string') addMail(t);
for (const root of [CORE, ...extensions])
  for (const f of walk(root))
    if (f.endsWith('.js') && !/\/(components|webpack|bin)\//.test(f)) {
      let body = readFileSync(f, 'utf8');
      if (body.includes('{{')) body = transformSync(body, { legalComments: 'none', target: 'es2024' }).code; // without comments
      // Default templates stand in the code as `...{{...}}...`; ones with a value put in while running cannot be built here.
      if (body.includes('{{'))
        for (const [, t] of body.matchAll(/`((?:\\[\s\S]|[^`\\])*)`/g))
          if (t.includes('{{') && !/(^|[^\\])\$\{/.test(t)) addMail(Function(`return \`${t}\``)());
    }
writeFileSync(
  path.join(HERE, '.gen/mails.mjs'),
  `export const specs = {\n${[...mails].map(([id, spec]) => `${JSON.stringify(id)}: ${spec}`).join(',\n')}\n};\n`
);

const shim = f => path.join(HERE, 'src/shims', f);
const REPLACED = [
  // [file ending, replacement]
  ['/dist/lib/postgres/connection.js', 'connection.mjs'],
  ['/dist/bin/lib/devEnvHelper.js', 'empty.mjs'],
  ['/dist/lib/middlewares/publicStatic.js', 'noStatic.mjs'],
  ['/dist/lib/middlewares/themePublicStatic.js', 'noStatic.mjs'],
  ['/dist/modules/import/adapters/NodeWorkerPool.js', 'noThreads.mjs'],
  ['/dist/lib/log/logger.js', 'logger.mjs'],
  ['/dist/modules/base/services/getAjv.js', 'getAjv.mjs'],
  ['/dist/modules/base/services/secret.js', 'secret.mjs']
];
const PACKAGES = {
  'express-rate-limit': 'rateLimit.mjs',
  config: 'config.mjs',
  sharp: 'sharp.mjs',
  undici: 'undici.mjs',
  ajv: 'ajv.mjs',
  'ajv-errors': 'empty.mjs',
  'ajv-formats': 'empty.mjs',
  '@graphql-tools/load-files': 'loadFiles.mjs',
  'node-cron': 'cron.mjs',
  webpack: 'empty.mjs',
  winston: 'empty.mjs',
  'cross-spawn': 'empty.mjs',
  handlebars: 'handlebars.mjs',
  touch: 'empty.mjs'
};
const ours = f => f.startsWith(CORE) || extensions.some(e => f.startsWith(e));
const adapt = {
  name: 'adapt',
  setup(b) {
    // The replacements use the store's own copy of a package, never a second one.
    b.onResolve({ filter: /^(pg|handlebars\/runtime)$/ }, a =>
      a.pluginData === 'again' ? undefined : b.resolve(a.path, { resolveDir: APP, kind: a.kind, pluginData: 'again' })
    );
    b.onResolve({ filter: /^[^./].*/ }, a => {
      if (a.kind !== 'entry-point' && PACKAGES[a.path] && !a.importer.startsWith(HERE + '/src'))
        return { path: shim(PACKAGES[a.path]) };
    });
    b.onResolve({ filter: /^(node:)?fs(\/promises)?$/ }, a =>
      ours(a.importer) ? { path: shim(a.path.endsWith('promises') ? 'fsPromises.mjs' : 'fs.mjs') } : undefined
    );
    b.onResolve({ filter: /^\.\.?\// }, a => {
      const full = path.resolve(a.resolveDir, a.path),
        hit = REPLACED.find(([end]) => full.endsWith(end));
      return hit ? { path: shim(hit[1]) } : undefined;
    });
    b.onResolve({ filter: /\.evershop\/buildchunks\// }, a => ({
      path: path.join(APP, '.evershop/build/chunks', path.basename(a.path))
    }));
    b.onResolve({ filter: /^@core\// }, a => {
      const full = path.join(CORE, a.path.slice(6)),
        hit = REPLACED.find(([end]) => full.endsWith(end));
      return { path: hit ? shim(hit[1]) : full };
    });
    b.onResolve({ filter: /^@evershop\/evershop\/lib\/(postgres|log)$/ }, a => ({
      path: shim(a.path.endsWith('log') ? 'logger.mjs' : 'connection.mjs')
    }));
    b.onLoad({ filter: /\.m?js$/ }, a => {
      if (!ours(a.path)) return;
      const url = JSON.stringify('file://' + virtual(a.path));
      let s = readFileSync(a.path, 'utf8')
        .replaceAll('import.meta.url', url)
        .replaceAll('import.meta.dirname', JSON.stringify(path.posix.dirname(virtual(a.path))));
      // An import of a path worked out while running goes through the list of modules.
      s = s.replace(/(^|[^.\w])import\((?!\s*['"])/g, '$1globalThis.__load(');
      if (a.path.endsWith('/lib/response/render.js'))
        s = s
          .replace(
            'function renderProduction(request, response, next) {',
            'async function renderProduction(request, response, next) {'
          )
          .replace(
            "const assets = JSON.parse(fs.readFileSync(assetsPath, 'utf8'));",
            "const assets = JSON.parse(fs.readFileSync(assetsPath, 'utf8')); await globalThis.__need(assets.css.map(c => path.resolve(getRouteBuildPath(route), 'client', path.basename(c))));"
          )
          .replace(
            '        renderProduction(request, response, next);',
            '        renderProduction(request, response, next).catch(next);'
          );
      if (a.path.endsWith('buildQuery[graphql].js'))
        s = s.replace(
          "query = readFileSync(queryPath, 'utf8');",
          "await globalThis.__need([queryPath]); query = readFileSync(queryPath, 'utf8');"
        );
      return { contents: s, loader: 'js', resolveDir: path.dirname(a.path) };
    });
  }
};
const result = await build({
  entryPoints: { worker: path.join(HERE, 'src/worker.mjs') },
  outdir: OUT,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'es2024',
  minify: true,
  keepNames: true,
  outExtension: { '.js': '.mjs' },
  external: ['cloudflare:*', 'pg-native', '@swc/*', 'tailwindcss', 'postcss', 'sass'],
  nodePaths: [path.join(APP, 'node_modules'), path.join(HERE, 'node_modules')],
  conditions: ['workerd', 'worker'],
  mainFields: ['main', 'module'],
  define: {
    'process.cwd': 'globalThis.__cwd',
    'process.exit': 'globalThis.__exit',
    'process.cpuUsage': 'globalThis.__cpu',
    'process.env.NODE_ENV': '"production"'
  },
  legalComments: 'none',
  logLevel: 'error',
  metafile: true,
  plugins: [adapt],
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = globalThis.__req ??= __cr('file:///app/'), __filename = '/app/worker.mjs', __dirname = '/app'; globalThis.__cwd ??= () => '/app'; globalThis.__cpu ??= () => ({ user: 0, system: 0 }); globalThis.__exit ??= c => { throw new Error('The store asked to stop (' + c + '). See the message above.'); };"
  }
});
writeFileSync(path.join(HERE, '.gen/meta.json'), JSON.stringify(result.metafile));

// Files a browser asks for: served by Cloudflare before the Worker runs.
const PUB = path.join(OUT, 'public'),
  assets = path.join(PUB, 'assets');
mkdirSync(assets, { recursive: true });
for (const f of walk(path.join(APP, '.evershop/build')))
  if (
    /\/client\/|\/chunks\//.test(f) &&
    !f.endsWith('/entry.js') &&
    /\.(js|css|woff2?|svg|png|jpe?g|webp|gif)$/.test(f)
  ) {
    const t = path.join(assets, path.relative(path.join(APP, '.evershop/build'), f));
    mkdirSync(path.dirname(t), { recursive: true });
    cpSync(f, t);
  }
for (const dir of ['public', `themes/${theme}/public`, `themes/${theme}/dist/public`])
  if (existsSync(path.join(APP, dir))) {
    cpSync(path.join(APP, dir), PUB, { recursive: true });
    cpSync(path.join(APP, dir), assets, { recursive: true });
  }
// Names with a code in them never change their content, so a browser need not ask again. The Worker sets its own headers (src/edge.mjs).
const forever = ['admin', 'frontStore', 'chunks', 'admin-vendor', 'frontstore-vendor'].filter(d =>
  existsSync(path.join(assets, d))
);
writeFileSync(
  path.join(PUB, '_headers'),
  [
    ...forever.map(
      d =>
        `/assets/${d}/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n  X-Content-Type-Options: nosniff\n`
    ),
    ...['/assets/fonts/*', '/fonts/*', '/assets/sample/*', '/sample/*'].map(
      d => `${d}\n  ! Cache-Control\n  Cache-Control: public, max-age=604800\n  X-Content-Type-Options: nosniff\n`
    )
  ].join('\n')
);
const size = walk(OUT)
  .filter(f => f.endsWith('.mjs'))
  .reduce((n, f) => n + statSync(f).size, 0);
console.log(`${mails.size} email texts`);
console.log(
  `Worker code ${(size / 1048576).toFixed(1)} MiB in ${walk(OUT).filter(f => f.endsWith('.mjs')).length} modules (limit 64 MiB), ${code.length} store modules`
);
