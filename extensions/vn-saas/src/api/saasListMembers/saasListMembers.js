import { handler } from '../../lib/core.js';
import { listMembers, requireMember } from '../../services/organizations.js';

export default handler(async request => listMembers((await requireMember(request)).org));
