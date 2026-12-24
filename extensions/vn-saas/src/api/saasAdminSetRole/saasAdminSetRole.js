import { handler } from '../../lib/core.js';
import { setAdminRole } from '../../services/admin.js';

export default handler(request => setAdminRole(request.params.id, request.body.role));
