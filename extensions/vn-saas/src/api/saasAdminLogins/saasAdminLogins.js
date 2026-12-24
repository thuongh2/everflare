import { handler } from '../../lib/core.js';
import { listLogins } from '../../services/legal/logins.js';

export default handler(() => listLogins());
