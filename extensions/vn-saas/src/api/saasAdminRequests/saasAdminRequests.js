import { handler } from '../../lib/core.js';
import { listRequests } from '../../services/legal/requests.js';

export default handler(() => listRequests());
