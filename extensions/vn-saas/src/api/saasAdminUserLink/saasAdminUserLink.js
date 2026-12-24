import { handler } from '../../lib/core.js';
import { staffLink } from '../../services/admin.js';

export default handler(request => staffLink(request.params.id));
