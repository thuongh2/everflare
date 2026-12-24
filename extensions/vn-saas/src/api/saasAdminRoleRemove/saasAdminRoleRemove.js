import { handler } from '../../lib/core.js';
import { removeRole } from '../../services/admin.js';

export default handler(request => removeRole(request.params.key));
