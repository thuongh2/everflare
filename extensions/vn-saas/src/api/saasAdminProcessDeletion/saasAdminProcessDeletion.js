import { handler } from '../../lib/core.js';
import { processDeletion } from '../../services/privacy.js';

export default handler(request => processDeletion(request.params.id, request.getCurrentUser().admin_user_id));
