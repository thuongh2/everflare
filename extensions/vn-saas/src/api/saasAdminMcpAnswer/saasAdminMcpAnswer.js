import { handler } from '../../lib/core.js';
import { staff } from '../../services/mcp/connections.js';
import { answerApproval } from '../../services/mcp/server.js';

export default handler(request =>
  answerApproval(staff(request), request.headers.cookie, request.params.id, request.body)
);
