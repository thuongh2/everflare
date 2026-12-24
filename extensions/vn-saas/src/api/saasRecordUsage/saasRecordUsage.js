import { handler } from '../../lib/core.js';
import { recordUsage } from '../../services/entitlements.js';
import { requireApiKey } from '../../services/organizations.js';

export default handler(async request => recordUsage(await requireApiKey(request), request.body));
