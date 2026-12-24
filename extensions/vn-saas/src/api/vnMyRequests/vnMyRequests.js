import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { requestsOf } from '../../services/legal/requests.js';

export default handler(async request => requestsOf(await requireCustomer(request)));
