import { handler } from '../../lib/core.js';
import { draftFlow } from '../../services/flow/admin.js';

export default handler(request => draftFlow(request.body));
