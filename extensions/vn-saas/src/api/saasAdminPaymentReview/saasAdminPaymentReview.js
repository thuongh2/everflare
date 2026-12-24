import { handler } from '../../lib/core.js';
import { paymentsToReview } from '../../services/payments.js';

export default handler(() => paymentsToReview());
