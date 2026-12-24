import { handler } from '../../lib/core.js';
import { revokeConnection, staff } from '../../services/mcp/connections.js';

export default handler(request => revokeConnection(staff(request), request.params.id));
