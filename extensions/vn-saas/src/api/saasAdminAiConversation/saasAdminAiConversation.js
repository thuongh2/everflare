import { adminChat } from '../../lib/aiRequest.js';
import { handler } from '../../lib/core.js';
import { getConversation } from '../../services/ai/chat.js';

export default handler(request => getConversation(adminChat(request), request.params.id));
