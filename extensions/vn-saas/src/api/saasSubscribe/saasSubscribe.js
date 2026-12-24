import { handler } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { subscribe } from '../../services/subscriptions.js';

export default handler(async request =>
  subscribe((await requireMember(request, ['owner', 'admin'])).org.organization_id, request.body.plan)
);
