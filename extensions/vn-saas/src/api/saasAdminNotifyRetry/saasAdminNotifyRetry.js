import { handler } from '../../lib/core.js';
import { retryMessage } from '../../services/notify/index.js';

export default handler(request => retryMessage(request.body));
