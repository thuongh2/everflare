import { handler } from '../../lib/core.js';
import { listPlans } from '../../services/subscriptions.js';

export default handler(() => listPlans());
