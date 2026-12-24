import { handler } from '../../lib/core.js';
import { saveIncident } from '../../services/legal/duties.js';

export default handler(request => saveIncident(null, request.body, request.getCurrentUser().email));
