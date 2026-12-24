import { handler } from '../../lib/core.js';
import { adminInvoices } from '../../services/subscriptions.js';

export default handler(() => adminInvoices());
