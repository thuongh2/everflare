// What a proxy in front of the machine version would do: say who the visitor is, and add the headers a browser protects itself with.
export const KEYS = [
  'COOKIE_SECRET',
  'JWT_ADMIN_SECRET',
  'JWT_ADMIN_REFRESH_SECRET',
  'JWT_CUSTOMER_SECRET',
  'JWT_CUSTOMER_REFRESH_SECRET',
  'CART_RECOVERY_TOKEN_SECRET',
  'ORDER_TRACKING_TOKEN_SECRET'
];
/** Without its own keys EverShop signs with a text that anyone can read in its source. Missing ones are made once and kept by the Durable Object. */
export const missingKeys = env => KEYS.filter(k => !(typeof env[k] === 'string' && env[k].length >= 32));

export function arrive(request, env) {
  const url = new URL(request.url),
    local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  if (url.protocol === 'http:' && !local && process.env.EVERSHOP_HOME_URL?.startsWith('https:')) {
    url.protocol = 'https:';
    return { answer: Response.redirect(url.href, 308) };
  }
  const headers = new Headers(request.headers);
  // The store takes the visitor's address from X-Forwarded-For. A visitor can write that header; only this one comes from Cloudflare.
  headers.delete('x-forwarded-for');
  headers.delete('forwarded');
  headers.delete('x-forwarded-host');
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-forwarded-for', ip);
  headers.set('x-forwarded-proto', url.protocol.slice(0, -1));
  // The source port comes from a Transform Rule that overwrites the header (README). Without that rule it is only the visitor's word.
  if (env.CLIENT_PORT_RULE !== 'on') headers.delete('x-client-port');
  // EverShop has no answer for HEAD, which monitors and link previews ask for. It gets the headers of the page.
  return { request: new Request(request, { headers, ...(request.method === 'HEAD' ? { method: 'GET' } : {}) }) };
}
const ALWAYS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin'
};
export function finish(response, request, env) {
  if (response.status === 101) return response;
  const out = new Response(request.method === 'HEAD' ? null : response.body, response),
    h = out.headers,
    safe = new URL(request.url).protocol === 'https:';
  if (request.method === 'HEAD') response.body?.cancel().catch(() => {});
  for (const [k, v] of Object.entries(ALWAYS)) if (!h.has(k)) h.set(k, v);
  if (safe) h.set('strict-transport-security', 'max-age=31536000');
  if (env.STAGE === 'staging') h.set('x-robots-tag', 'noindex, nofollow');
  h.delete('x-powered-by');
  const cookies = h.getSetCookie();
  if (cookies.length) {
    h.delete('set-cookie');
    for (const c of cookies)
      h.append(
        'set-cookie',
        c + (/;\s*samesite=/i.test(c) ? '' : '; SameSite=Lax') + (!safe || /;\s*secure(;|$)/i.test(c) ? '' : '; Secure')
      );
  }
  return out;
}
