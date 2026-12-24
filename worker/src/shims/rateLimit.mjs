// express-rate-limit counts in memory, which every Worker instance has for itself. Short limits use Cloudflare's rate
// limiting binding, long ones (signing in) are counted in the Durable Object.
import { here } from '../scope.mjs';
/** One visitor holds a whole IPv6 network and can change address at will, so the network (/56) is counted, as the real package does. */
export const ipKeyGenerator = ip => {
  if (!ip.includes(':')) return ip;
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1); // an IPv4 address written as IPv6
  const [left, right] = ip.split('::').map(part => (part ? part.split(':') : []));
  const groups = right ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
  return groups
    .slice(0, 4)
    .map(g => g.toLowerCase().padStart(4, '0'))
    .join(':')
    .slice(0, 17);
};
export function rateLimit(options) {
  const { windowMs, limit, handler } = options;
  return async (request, response, next) => {
    const { env } = here(),
      ip = ipKeyGenerator(request.headers['cf-connecting-ip'] ?? 'local');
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
export default rateLimit;
