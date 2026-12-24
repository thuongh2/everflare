import { handler } from '../../lib/core.js';
import { requireMember, updateOrganization } from '../../services/organizations.js';

export default handler(async request =>
  updateOrganization((await requireMember(request, ['owner', 'admin'])).org, request.body)
);
