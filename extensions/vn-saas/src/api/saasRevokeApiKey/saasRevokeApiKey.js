import { handler } from '../../lib/core.js';
import { requireMember, revokeApiKey } from '../../services/organizations.js';

export default handler(async request =>
  revokeApiKey((await requireMember(request, ['owner', 'admin'])).org, request.params.key)
);
