import { handler } from '../../lib/core.js';
import { trackPage } from '../../services/warehouse.js';

export default handler(request => trackPage(request.params.id));
