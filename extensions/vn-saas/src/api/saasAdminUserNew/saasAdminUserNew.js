import { handler } from '../../lib/core.js';
import { addStaff } from '../../services/admin.js';

export default handler(request => addStaff(request.body));
