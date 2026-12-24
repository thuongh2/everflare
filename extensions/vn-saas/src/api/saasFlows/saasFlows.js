import { handler } from '../../lib/core.js';
import { listFlows } from '../../services/flow/admin.js';

export default handler(() => listFlows());
