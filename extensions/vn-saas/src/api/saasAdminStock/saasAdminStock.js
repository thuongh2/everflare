import { handler } from '../../lib/core.js';
import { stock } from '../../services/warehouse.js';

export default handler(request => stock(request.query.search));
