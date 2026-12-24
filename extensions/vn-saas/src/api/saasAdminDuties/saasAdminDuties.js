import { handler } from '../../lib/core.js';
import { listDuties } from '../../services/legal/duties.js';

export default handler(() => listDuties());
