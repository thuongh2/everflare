import { handler } from '../../lib/core.js';
import { changeStock } from '../../services/warehouse.js';

export default handler(request => changeStock(request.body, request.getCurrentUser().email));
