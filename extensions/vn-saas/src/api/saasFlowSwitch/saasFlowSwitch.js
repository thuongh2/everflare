import { handler } from '../../lib/core.js';
import { switchFlow } from '../../services/flow/admin.js';

export default handler(request => switchFlow(request.params.id, request.body.active, request.getCurrentUser()));
