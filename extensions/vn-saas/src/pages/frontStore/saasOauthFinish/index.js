import { linkWaiting } from '../../../services/social.js';

/** Reached after signing in the usual way, when a Google or Facebook account waits to be linked. */
export default async (request, response, next) => {
  try {
    const { socialWaiting: waiting, customerID: id } = request.session;
    if (!id) {
      response.redirect('/account/login');
      return;
    }
    if (waiting?.provider) await linkWaiting(id, waiting);
    // EverShop's sign-in form fetches this address once before it goes here, so the way back must still be known the second time.
    if (waiting) request.session.socialWaiting = { redirect: waiting.redirect };
    response.redirect(waiting?.redirect ?? '/');
  } catch (e) {
    next(e);
  }
};
