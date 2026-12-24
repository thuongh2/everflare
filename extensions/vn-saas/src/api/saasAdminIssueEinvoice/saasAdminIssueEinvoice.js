import { handler } from '../../lib/core.js';
import { issueEinvoice } from '../../services/einvoice.js';

export default handler(request => issueEinvoice(request.params.id, request.body, request.getCurrentUser().email));
