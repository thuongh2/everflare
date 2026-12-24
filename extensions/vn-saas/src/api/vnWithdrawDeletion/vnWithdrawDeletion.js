import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { withdrawDeletion } from '../../services/privacy.js';

export default handler(async request => withdrawDeletion(await requireCustomer(request)));
