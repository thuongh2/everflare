import { adminChat } from '../../lib/aiRequest.js';
import { handler } from '../../lib/core.js';
import { aiReady } from '../../services/ai/model.js';
import { listConversations } from '../../services/ai/chat.js';

export default handler(async request => ({
  ready: aiReady(),
  conversations: await listConversations(adminChat(request))
}));
