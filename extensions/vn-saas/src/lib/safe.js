/** What a browser needs to be told, for stores without a proxy that does it. The Cloudflare version sets the same in worker/src/edge.mjs. */
export default (request, response, next) => {
  response.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN' });
  if (!response.get('Referrer-Policy')) response.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.removeHeader('X-Powered-By');
  // Another site cannot act with somebody's sign-in. `secure` only where the visitor really came by https, or the cookie would be dropped.
  if (request.session?.cookie) Object.assign(request.session.cookie, { sameSite: 'lax', secure: request.secure });
  next();
};
