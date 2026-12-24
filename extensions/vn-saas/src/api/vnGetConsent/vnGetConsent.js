import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { currentConsent } from '../../services/privacy.js';

export default handler(async request => currentConsent((await requireCustomer(request)).customer_id));
