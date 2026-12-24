import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { handler } from '../../lib/core.js';
import { registerWebhook } from '../../services/payments.js';

export default handler(() => registerWebhook(`${getBaseUrl()}/api/saas/payos/webhook`));
