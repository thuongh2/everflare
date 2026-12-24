import { handler } from '../../lib/core.js';
import { setStaffActive } from '../../services/admin.js';

export default handler(request => setStaffActive(request.getCurrentUser(), request.params.id, request.body.active));
