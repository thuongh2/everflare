import { adminChat } from '../../lib/aiRequest.js';
import { handler } from '../../lib/core.js';
import { deleteConversation } from '../../services/ai/chat.js';

export default handler(request => deleteConversation(adminChat(request), request.params.id));
