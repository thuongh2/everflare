import { handler } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { payInvoice } from '../../services/payments.js';

export default handler(async request => {
  const { org } = await requireMember(request, ['owner', 'admin']);
  return payInvoice(org.organization_id, request.params.invoice, request.body.method, request.ip);
});
