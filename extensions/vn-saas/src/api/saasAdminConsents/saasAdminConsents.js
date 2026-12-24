import { handler } from '../../lib/core.js';
import { email } from '../../lib/core.js';
import { consentsOf } from '../../services/legal/consent.js';

export default handler(request => consentsOf(email(request.body.email)));
