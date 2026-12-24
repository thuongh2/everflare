import { handler } from '../../lib/core.js';
import { listApiKeys, requireMember } from '../../services/organizations.js';

export default handler(async request => listApiKeys((await requireMember(request, ['owner', 'admin'])).org));
