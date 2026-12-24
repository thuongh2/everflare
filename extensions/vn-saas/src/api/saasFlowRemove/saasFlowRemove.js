import { handler } from '../../lib/core.js';
import { removeFlow } from '../../services/flow/admin.js';

export default handler(request => removeFlow(request.params.id));
