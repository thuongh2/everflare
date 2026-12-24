import { handler } from '../../lib/core.js';
import { handleRequest } from '../../services/legal/requests.js';

export default handler(request => handleRequest(request.params.id, request.body, request.getCurrentUser().email));
