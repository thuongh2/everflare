import { handler } from '../../lib/core.js';
import { adminSubscriptions } from '../../services/subscriptions.js';

export default handler(() => adminSubscriptions());
