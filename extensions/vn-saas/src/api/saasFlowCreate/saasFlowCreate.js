import { handler } from '../../lib/core.js';
import { saveFlow } from '../../services/flow/admin.js';

export default handler(request => saveFlow(null, request.body));
