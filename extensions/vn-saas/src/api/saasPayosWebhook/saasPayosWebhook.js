import { error } from '@evershop/evershop/lib/log';
import { receive } from '../../services/pay/links.js';

/** The address that stores registered at payOS before the other gateways existed. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  const [status, body] = await receive('payos', request, error);
  response.status(status).json(body);
};
