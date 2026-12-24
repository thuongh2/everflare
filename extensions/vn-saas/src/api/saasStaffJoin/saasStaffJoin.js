import { handler } from '../../lib/core.js';
import { joinStaff } from '../../services/admin.js';

export default handler(request => joinStaff(request.body));
