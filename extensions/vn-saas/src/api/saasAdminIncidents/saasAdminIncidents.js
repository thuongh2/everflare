import { handler } from '../../lib/core.js';
import { listIncidents } from '../../services/legal/duties.js';

export default handler(() => listIncidents());
