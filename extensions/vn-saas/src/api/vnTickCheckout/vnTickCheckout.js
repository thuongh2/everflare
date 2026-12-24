import { handler } from '../../lib/core.js';
import { tickCheckout } from '../../services/legal/consent.js';

export default handler(request => tickCheckout(request));
