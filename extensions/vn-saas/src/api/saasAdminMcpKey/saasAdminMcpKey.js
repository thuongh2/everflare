import { handler } from '../../lib/core.js';
import { createKey, staff } from '../../services/mcp/connections.js';

export default handler(request => createKey(staff(request), request.body));
