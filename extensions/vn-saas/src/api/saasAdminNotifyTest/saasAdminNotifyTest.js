import { handler } from '../../lib/core.js';
import { testChannel } from '../../services/notify/index.js';

export default handler(request => testChannel(request.body));
