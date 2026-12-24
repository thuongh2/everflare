import { handler } from '../../lib/core.js';
import { testXinvoice } from '../../services/einvoice.js';

export default handler(() => testXinvoice());
