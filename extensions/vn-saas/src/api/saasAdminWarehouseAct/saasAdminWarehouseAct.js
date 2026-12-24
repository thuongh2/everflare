import { handler } from '../../lib/core.js';
import { act } from '../../services/warehouse.js';

export default handler(request => act(request.params.id, request.body, request.getCurrentUser().email));
