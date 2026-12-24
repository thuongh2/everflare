import { handler } from '../../lib/core.js';
import { incidentPaper } from '../../services/legal/duties.js';

export default handler(request => incidentPaper(request.params.id));
