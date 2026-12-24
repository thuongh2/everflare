import { error } from '@evershop/evershop/lib/log';
import { handler } from '../../lib/core.js';
import { paymentPage } from '../../services/pay/orders.js';

export default handler(request => paymentPage(request.params.id, request.query.check === '1', error));
