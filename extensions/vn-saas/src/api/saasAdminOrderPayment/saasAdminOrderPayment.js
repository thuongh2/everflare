import { handler } from '../../lib/core.js';
import { orderPayment } from '../../services/pay/orders.js';

export default handler(request => orderPayment(request.params.id));
