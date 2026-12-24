import { handler } from '../../lib/core.js';
import { settleRefund } from '../../services/pay/refunds.js';

const by = request => request.getCurrentUser()?.email ?? null;

export default handler(request => settleRefund(request.params.id, request.body, by(request)));
