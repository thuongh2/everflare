import { handler } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { cancelSubscription } from '../../services/subscriptions.js';

export default handler(async request =>
  cancelSubscription((await requireMember(request, ['owner', 'admin'])).org.organization_id)
);
