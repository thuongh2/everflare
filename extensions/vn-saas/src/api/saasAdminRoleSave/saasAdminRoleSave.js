import { handler } from '../../lib/core.js';
import { saveRole } from '../../services/admin.js';

export default handler(request => saveRole(request.body));
