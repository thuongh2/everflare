import { handler } from '../../lib/core.js';
import { savePlan } from '../../services/subscriptions.js';

export default handler(request => savePlan(request.body));
