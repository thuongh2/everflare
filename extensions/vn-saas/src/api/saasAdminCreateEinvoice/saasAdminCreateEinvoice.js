import { handler } from '../../lib/core.js';
import { draftForOrderNumber } from '../../services/einvoice.js';

export default handler(request => draftForOrderNumber(request.body));
