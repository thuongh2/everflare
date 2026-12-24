import { handler } from '../../lib/core.js';
import { revokeApiKey } from '../../services/api/keys.js';

export default handler(request => revokeApiKey(request.params.id));
