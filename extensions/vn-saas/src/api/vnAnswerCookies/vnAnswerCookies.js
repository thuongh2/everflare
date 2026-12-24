import { handler } from '../../lib/core.js';
import { answerCookies } from '../../services/legal/consent.js';

export default handler(request => answerCookies(request));
