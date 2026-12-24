import { handler } from '../../lib/core.js';
import { inviteMember, requireMember } from '../../services/organizations.js';

export default handler(async request =>
  inviteMember((await requireMember(request, ['owner', 'admin'])).org, request.body)
);
