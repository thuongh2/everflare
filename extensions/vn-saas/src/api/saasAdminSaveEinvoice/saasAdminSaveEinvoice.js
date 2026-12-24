import { handler } from '../../lib/core.js';
import { saveEinvoice } from '../../services/einvoice.js';

export default handler(request => saveEinvoice(request.params.id, request.body));
