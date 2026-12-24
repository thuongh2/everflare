import { handler } from '../../lib/core.js';
import { saveDuty } from '../../services/legal/duties.js';

export default handler(request => saveDuty(request.params.id, request.body, request.getCurrentUser().email));
