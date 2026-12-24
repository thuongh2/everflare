import { handler } from '../../lib/core.js';
import { recheckOrder } from '../../services/pay/orders.js';

export default handler(request => recheckOrder(request.params.id));
