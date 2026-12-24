import { handler } from '../../lib/core.js';
import { saveFlow } from '../../services/flow/admin.js';

export default handler(request => saveFlow(request.params.id, request.body));
