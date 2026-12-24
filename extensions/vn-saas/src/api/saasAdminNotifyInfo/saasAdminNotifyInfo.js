import { handler } from '../../lib/core.js';
import { notifyInfo } from '../../services/notify/index.js';

export default handler(request => notifyInfo(request.query.range));
