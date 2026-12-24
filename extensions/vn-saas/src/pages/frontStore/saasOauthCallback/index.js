import { error } from '@evershop/evershop/lib/log';
import { HttpError } from '../../../lib/core.js';
import { logLogin } from '../../../services/legal/logins.js';
import { customerFor, finishSocial, linkWaiting } from '../../../services/social.js';

// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  const { social: flow, socialWaiting: waiting } = request.session;
  delete request.session.social; // each start is good for one return
  const back = (why, redirect = flow?.redirect) =>
    response.redirect(
      `/account/login?social=${why}${redirect && redirect !== '/' ? `&redirect=${encodeURIComponent(redirect)}` : ''}`
    );
  if (request.query.error) {
    back('canceled');
    return;
  }
  let person;
  try {
    person = await finishSocial(flow, request.params.provider, request.originalUrl.split('?')[1] ?? '');
    const id = await customerFor(person, request);
    if (waiting) {
      if (waiting.provider) await linkWaiting(id, waiting);
      delete request.session.socialWaiting;
    }
    await request.loginCustomer(id, e => {
      if (e) {
        error(e);
        back('failed');
        return;
      }
      logLogin(
        {
          kind: 'customer',
          event: 'login',
          method: person.provider,
          id,
          email: request.getCurrentCustomer()?.email ?? person.email
        },
        request
      );
      response.redirect(flow.redirect);
    });
  } catch (e) {
    const known = e instanceof HttpError && ['expired', 'noemail', 'exists', 'disabled'].includes(e.code);
    if (!known) error(e);
    if (e.code === 'exists') {
      request.session.socialWaiting = { ...person, at: Date.now(), redirect: flow.redirect };
      back('exists', '/oauth/finish');
      return;
    }
    back(known ? e.code : 'failed');
  }
};
