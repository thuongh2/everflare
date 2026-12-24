import { shopChat, streaming } from '../../lib/aiRequest.js';
import { send } from '../../services/ai/chat.js';

export default streaming(async request => send(await shopChat(request), request.body));
