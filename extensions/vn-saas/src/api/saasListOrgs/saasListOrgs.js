import { handler } from '../../lib/core.js';
import { listOrganizations, requireCustomer } from '../../services/organizations.js';

export default handler(async request => listOrganizations(await requireCustomer(request)));
