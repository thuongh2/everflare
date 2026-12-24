import { adminChat, streaming } from '../../lib/aiRequest.js';
import { send } from '../../services/ai/chat.js';

export default streaming(request => send(adminChat(request), request.body));
