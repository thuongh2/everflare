import { handler } from '../../lib/core.js';
import { adminPlans } from '../../services/subscriptions.js';

export default handler(() => adminPlans());
