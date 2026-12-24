import { handler } from '../../lib/core.js';
import { listPolicies } from '../../services/legal/policies.js';

export default handler(() => listPolicies());
