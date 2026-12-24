import { handler } from '../../lib/core.js';
import { skipEinvoice } from '../../services/einvoice.js';

export default handler(request => skipEinvoice(request.params.id));
