import { handler } from '../../lib/core.js';
import { saveIncident } from '../../services/legal/duties.js';

export default handler(request => saveIncident(request.params.id, request.body, request.getCurrentUser().email));
