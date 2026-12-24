import { handler } from '../../lib/core.js';
import { listAdmins } from '../../services/admin.js';

export default handler(() => listAdmins());
