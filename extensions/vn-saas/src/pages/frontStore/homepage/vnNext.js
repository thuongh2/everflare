import { safePath } from '../../../services/social.js';

/** After sign-up: go on to the page the visitor was heading for (see ui/next.jsx). Works once. */
export default (request, response, next) => {
  const wanted = request.cookies?.vn_next;
  // EverShop also fetches pages in the background after signing in; only a real visit may use up the cookie.
  if ((request.get('sec-fetch-dest') || 'document') !== 'document') return next();
  if (!wanted || !request.getCurrentCustomer?.()) return next();
  response.clearCookie('vn_next', { path: '/' });
  const path = safePath(wanted);
  if (path === '/') return next();
  response.redirect(302, path);
};
