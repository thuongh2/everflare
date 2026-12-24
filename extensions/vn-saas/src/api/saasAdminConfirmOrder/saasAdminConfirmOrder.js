import { handler } from '../../lib/core.js';
import { confirmOrder } from '../../services/pay/orders.js';

const by = request => request.getCurrentUser()?.email ?? null;

export default handler(request => confirmOrder(request.params.id, request.body, by(request)));
