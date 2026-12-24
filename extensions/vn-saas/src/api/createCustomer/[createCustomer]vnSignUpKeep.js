import { getDelegate } from '@evershop/evershop/lib/middleware/delegate';
import { error } from '@evershop/evershop/lib/log';
import { keepSignUp } from '../../services/legal/consent.js';
import { logLogin } from '../../services/legal/logins.js';

export default async (request, response, next) => {
  const customer = await getDelegate('createCustomer', request);
  if (customer && request.locals.vnSignUp) {
    await keepSignUp(customer, request.locals.vnSignUp, 'register', request).catch(error);
    await logLogin(
      { kind: 'customer', event: 'register', id: customer.customer_id ?? customer.insertId, email: customer.email },
      request
    );
  }
  next();
};
