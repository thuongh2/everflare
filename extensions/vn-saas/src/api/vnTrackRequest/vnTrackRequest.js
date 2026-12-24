import { handler } from '../../lib/core.js';
import { trackRequest } from '../../services/legal/requests.js';

export default handler(request => trackRequest(request.body));
