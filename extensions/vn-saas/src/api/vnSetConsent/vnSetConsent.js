import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { recordConsent } from '../../services/privacy.js';

export default handler(async request => recordConsent(await requireCustomer(request), request.body, request));
