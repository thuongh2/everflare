import { handler } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { payEarly } from '../../services/subscriptions.js';

export default handler(async request =>
  payEarly((await requireMember(request, ['owner', 'admin'])).org.organization_id)
);
