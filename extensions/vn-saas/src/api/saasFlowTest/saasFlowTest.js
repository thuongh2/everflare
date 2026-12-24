import { handler } from '../../lib/core.js';
import { testFlow } from '../../services/flow/admin.js';

export default handler(request => testFlow(request.body));
