import { handler } from '../../lib/core.js';
import { slip } from '../../services/warehouse.js';

export default handler(request => slip(request.params.id));
