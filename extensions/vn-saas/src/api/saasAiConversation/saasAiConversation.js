import { shopChat } from '../../lib/aiRequest.js';
import { handler } from '../../lib/core.js';
import { getConversation } from '../../services/ai/chat.js';

export default handler(async request => getConversation(await shopChat(request), request.params.id));
