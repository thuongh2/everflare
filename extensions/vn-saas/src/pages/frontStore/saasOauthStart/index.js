import { error } from '@evershop/evershop/lib/log';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { safePath, startSocial } from '../../../services/social.js';

// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  const { provider } = request.params;
  if (request.isCustomerLoggedIn()) {
    response.redirect(safePath(request.query.redirect));
    return;
  }
  try {
    const { url, flow } = await startSocial(
      provider,
      `${getBaseUrl()}/oauth/${provider}/callback`,
      request.query.redirect
    );
    request.session.social = flow;
    response.redirect(url);
  } catch (e) {
    error(e);
    response.redirect('/account/login?social=failed');
  }
};
