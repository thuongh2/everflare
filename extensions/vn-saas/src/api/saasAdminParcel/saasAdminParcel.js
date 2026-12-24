import { handler } from '../../lib/core.js';
import { moveParcel } from '../../services/warehouse.js';

export default handler(request =>
  moveParcel(request.params.id, request.body.status, request.body.note, request.getCurrentUser().email)
);
