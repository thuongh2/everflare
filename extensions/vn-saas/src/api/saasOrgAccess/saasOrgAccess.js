import { handler } from '../../lib/core.js';
import { entitlements } from '../../services/entitlements.js';
import { requireMember } from '../../services/organizations.js';

export default handler(async request => entitlements((await requireMember(request)).org.organization_id));
