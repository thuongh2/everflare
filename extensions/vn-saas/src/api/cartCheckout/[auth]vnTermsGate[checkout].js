import { error } from '@evershop/evershop/lib/log';
import { translate } from '@evershop/evershop/lib/locale/translate/translate';
import { HttpError } from '../../lib/core.js';
import { checkOrder } from '../../services/legal/consent.js';

/** The law wants the buyer to agree to the terms before an order is placed. */
export default async (request, response, next) => {
  try {
    await checkOrder(request.params.cart_id);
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
