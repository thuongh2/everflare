import { handler } from '../../lib/core.js';
import { findRecipients } from '../../services/notify/index.js';

export default handler(request => findRecipients(request.body));
