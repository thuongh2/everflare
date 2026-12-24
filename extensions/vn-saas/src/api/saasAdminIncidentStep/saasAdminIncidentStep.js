import { handler } from '../../lib/core.js';
import { stepIncident } from '../../services/legal/duties.js';

export default handler(request => stepIncident(request.params.id, request.body));
