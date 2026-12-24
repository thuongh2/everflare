import { handler } from '../../lib/core.js';
import { requireCustomer } from '../../services/organizations.js';
import { exportData } from '../../services/privacy.js';

export default handler(async request => exportData(await requireCustomer(request)));
