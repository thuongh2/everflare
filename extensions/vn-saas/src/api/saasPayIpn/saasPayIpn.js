import { error } from '@evershop/evershop/lib/log';
import { receive } from '../../services/pay/links.js';

/** Payment gateways report here. The signature decides, not who calls. */
// eslint-disable-next-line no-unused-vars
export default async (request, response, next) => {
  const [status, body] = await receive(request.params.provider, request, error);
  if (body) response.status(status).json(body);
  else response.status(status).end();
};
