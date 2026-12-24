import { handler } from '../../lib/core.js';
import { createApiKey } from '../../services/api/keys.js';

export default handler(request => createApiKey(request.getCurrentUser(), request.body));
