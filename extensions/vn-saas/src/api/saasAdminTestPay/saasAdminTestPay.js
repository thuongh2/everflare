import { handler } from '../../lib/core.js';
import { provider } from '../../services/pay/providers.js';

export default handler(async request => {
  await provider(request.params.provider).test();
  return { ok: true };
});
