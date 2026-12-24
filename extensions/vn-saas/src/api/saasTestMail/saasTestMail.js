import { handler } from '../../lib/core.js';
import { testMail } from '../../services/mail.js';

export default handler(request => testMail(request.getCurrentUser().email));
