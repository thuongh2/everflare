import { handler } from '../../lib/core.js';
import { resolvePayment } from '../../services/payments.js';

export default handler(request => resolvePayment(request.params.id, request.body));
