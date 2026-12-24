import './env.mjs';
import { httpServerHandler } from 'cloudflare:node';
import './registry.mjs';
import { pool } from '@core/lib/postgres/connection.js';
import { boot } from './boot.mjs';
import { arrive, finish } from './edge.mjs';
import { image } from './images.mjs';
import { serve } from './r2.mjs';
import { scope, settled } from './scope.mjs';
import { prepare } from './setup.mjs';
export { Backstage } from './backstage.mjs';

const store = httpServerHandler({ port: 8080 });
const backstage = env => env.BACKSTAGE.get(env.BACKSTAGE.idFromName('store'), { locationHint: 'apac' });
async function asset(request, env, pathname) {
  const built = await env.ASSETS.fetch(new Request(new URL(pathname, request.url), { headers: request.headers }));
  if (built.status !== 404) return built;
  return pathname.startsWith('/assets/') ? serve(request, env, decodeURIComponent(pathname.slice(8))) : null;
}
/** For an uptime monitor: does the database answer, and does the background work get done? */
async function health(env, ctx) {
  const mine = { env, ctx },
    wait = (p, ms) =>
      Promise.race([
        p,
        new Promise((_, no) => {
          setTimeout(() => no(new Error('late')), ms);
        })
      ]);
  const database = await scope.run(mine, () =>
    wait(pool.query('SELECT 1'), 5000).then(
      () => true,
      () => false
    )
  );
  ctx.waitUntil(
    settled(mine)
      .then(() => mine.pool?.end())
      .catch(() => {})
  );
  const background = await wait(backstage(env).well(), 5000).catch(() => false);
  return Response.json(
    { database, background, version: env.VERSION?.id },
    { status: database && background ? 200 : 503, headers: { 'cache-control': 'no-store' } }
  );
}
async function answer(request, env, ctx) {
  const { pathname } = new URL(request.url);
  if (request.method === 'GET') {
    if (pathname === '/healthz') return health(env, ctx);
    if (/\/images$/.test(pathname)) {
      const r = await image(request, env, ctx, p => asset(new Request(request.url), env, p));
      if (r) return r;
    }
    if (/\.[a-z0-9]{2,5}$/i.test(pathname)) {
      const r = await asset(request, env, pathname);
      if (r) return r;
    }
  }
  const mine = { env, ctx };
  return scope.run(mine, async () => {
    try {
      await boot();
      return await store.fetch(request, env, ctx);
    } finally {
      // First let started work end, then ring: an event must be stored before anyone looks for it.
      ctx.waitUntil(
        settled(mine).then(() =>
          Promise.all([mine.wrote ? backstage(env).ring() : undefined, mine.pool?.end().catch(() => {})])
        )
      );
    }
  });
}
export default {
  async fetch(request, env, ctx) {
    const wait = await prepare(request, env, ctx, backstage);
    if (wait) return finish(wait, request, env);
    const { request: ready, answer: early } = arrive(request, env);
    return early ?? finish(await answer(ready, env, ctx), request, env);
  },
  // Cloudflare Cron Trigger: a safety net, in case the alarm was lost.
  async scheduled(event, env) {
    await backstage(env).check();
  }
};
