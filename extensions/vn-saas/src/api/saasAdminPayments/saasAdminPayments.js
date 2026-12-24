import { handler } from '../../lib/core.js';
import { paymentsPage } from '../../services/payments.js';

export default handler(() => paymentsPage());
