import { handler } from '../../lib/core.js';
import { refundReview } from '../../services/pay/refunds.js';

const by = request => request.getCurrentUser()?.email ?? null;

export default handler(request => refundReview(request.params.id, by(request)));
