import { handler } from '../../lib/core.js';
import { listAudit } from '../../services/admin.js';

export default handler(() => listAudit());
