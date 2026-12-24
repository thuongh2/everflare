import { handler } from '../../lib/core.js';
import { exportLogins } from '../../services/legal/logins.js';

export default handler(request => exportLogins(request.body));
