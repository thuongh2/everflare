// express-rate-limit counts in memory, which every Worker instance has for itself. Short limits use Cloudflare's rate
// limiting binding, long ones (signing in) are counted in the Durable Object.
import { here } from '../scope.mjs';
export function rateLimit(options) {
  const { windowMs, limit, handler } = options;
  return async (request, response, next) => {
    const { env } = here(),
      ip = request.headers['cf-connecting-ip'] ?? 'local';
    let ok = true;
    try {
      if (windowMs <= 60000) {
        const b = limit > 200 ? env.LIMIT_PAGE : env.LIMIT_API;
        ok = !b || (await b.limit({ key: ip })).success;
      } else
        ok = await env.BACKSTAGE.get(env.BACKSTAGE.idFromName('limits')).allow(
          `${ip}:${windowMs}:${limit}`,
          limit,
          windowMs
        );
    } catch (e) {
      console.error('Rate limit not checked:', e);
    }
    return ok ? next() : handler(request, response, next, options);
  };
}
export const ipKeyGenerator = ip => ip;
export default rateLimit;
