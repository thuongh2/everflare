import { handler, pool } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { summary } from '../../services/subscriptions.js';

export default handler(async request => summary(pool, (await requireMember(request)).org.organization_id));
