import { handler } from '../../lib/core.js';
import { entitlements } from '../../services/entitlements.js';
import { requireApiKey } from '../../services/organizations.js';

export default handler(async request => entitlements(await requireApiKey(request)));
