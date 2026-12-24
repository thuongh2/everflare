import { handler } from '../../lib/core.js';
import { listEinvoices } from '../../services/einvoice.js';

export default handler(() => listEinvoices());
