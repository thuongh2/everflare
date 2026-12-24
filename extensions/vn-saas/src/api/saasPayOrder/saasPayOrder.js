import { handler } from '../../lib/core.js';
import { payOrder } from '../../services/pay/orders.js';

export default handler(request => payOrder(request.params.id, request.body.method, request.ip));
