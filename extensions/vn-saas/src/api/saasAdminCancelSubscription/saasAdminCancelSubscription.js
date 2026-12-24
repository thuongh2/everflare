import { handler } from '../../lib/core.js';
import { adminCancel } from '../../services/subscriptions.js';

export default handler(request => adminCancel(request.params.org));
