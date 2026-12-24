import { handler } from '../../lib/core.js';
import { getRun } from '../../services/flow/admin.js';

export default handler(request => getRun(request.params.id));
