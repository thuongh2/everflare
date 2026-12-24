import { handler } from '../../lib/core.js';
import { getEinvoice } from '../../services/einvoice.js';

export default handler(request => getEinvoice(request.params.id));
