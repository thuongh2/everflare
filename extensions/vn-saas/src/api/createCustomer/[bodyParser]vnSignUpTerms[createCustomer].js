import { error } from '@evershop/evershop/lib/log';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';
import { HttpError } from '../../lib/core.js';
import { checkSignUp } from '../../services/legal/consent.js';

/** The law wants people to agree to the terms before an account is opened. */
export default async (request, response, next) => {
  try {
    request.locals.vnSignUp = await checkSignUp(request);
    next();
  } catch (e) {
    if (!(e instanceof HttpError)) error(e);
    const status = e.status ?? 500;
    response.status(status).json({
      error: {
        status,
        code: e.code ?? 'INTERNAL_ERROR',
        message: status === 500 ? 'Internal error' : translate('Please agree to the terms of sale first.')
      }
    });
  }
};
