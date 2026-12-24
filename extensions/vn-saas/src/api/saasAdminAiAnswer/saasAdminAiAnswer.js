import { adminChat, streaming } from '../../lib/aiRequest.js';
import { answer } from '../../services/ai/chat.js';

export default streaming(request => answer(adminChat(request), request.body));
