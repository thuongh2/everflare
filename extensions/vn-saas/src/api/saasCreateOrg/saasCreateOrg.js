import { handler } from '../../lib/core.js';
import { createOrganization, requireCustomer } from '../../services/organizations.js';

export default handler(async request => createOrganization(await requireCustomer(request), request.body));
