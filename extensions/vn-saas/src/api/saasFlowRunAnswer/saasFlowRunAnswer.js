import { handler } from '../../lib/core.js';
import { answerRun } from '../../services/flow/admin.js';

export default handler(request => answerRun(request.params.id, request.body.what));
