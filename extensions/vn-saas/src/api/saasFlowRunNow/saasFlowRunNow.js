import { handler } from '../../lib/core.js';
import { runNow } from '../../services/flow/admin.js';

export default handler(request => runNow(request.params.id));
