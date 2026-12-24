import { handler } from '../../lib/core.js';
import { createApiKey, requireMember } from '../../services/organizations.js';

export default handler(async request =>
  createApiKey((await requireMember(request, ['owner', 'admin'])).org, request.body.name)
);
