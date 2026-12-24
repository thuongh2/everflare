import { handler } from '../../lib/core.js';
import { savePolicy } from '../../services/legal/policies.js';

export default handler(request => savePolicy(request.params.slug, request.body, request.getCurrentUser().email));
