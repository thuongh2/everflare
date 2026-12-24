import { handler } from '../../lib/core.js';
import { settleCod } from '../../services/warehouse.js';

export default handler(request => settleCod(request.body, request.getCurrentUser().email));
