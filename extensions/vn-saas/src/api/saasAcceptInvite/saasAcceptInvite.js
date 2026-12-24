import { handler } from '../../lib/core.js';
import { acceptInvite, requireCustomer } from '../../services/organizations.js';

export default handler(async request => acceptInvite(await requireCustomer(request), request.body.token));
