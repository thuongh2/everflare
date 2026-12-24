import { handler } from '../../lib/core.js';
import { openRequest } from '../../services/legal/requests.js';

export default handler(request => openRequest(request.body, { customer: request.getCurrentCustomer(), request }));
