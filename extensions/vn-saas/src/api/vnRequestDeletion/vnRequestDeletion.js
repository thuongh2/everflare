import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { requestDeletion } from '../../services/privacy.js';

export default handler(async request => requestDeletion(await requireCustomer(request)));
