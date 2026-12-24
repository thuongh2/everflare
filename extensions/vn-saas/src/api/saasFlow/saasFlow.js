import { handler } from '../../lib/core.js';
import { getFlow } from '../../services/flow/admin.js';

export default handler(request => getFlow(request.params.id));
