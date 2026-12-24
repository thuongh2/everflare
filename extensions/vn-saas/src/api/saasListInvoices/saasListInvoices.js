import { error } from '@evershop/evershop/lib/log';
import { handler, settings } from '../../lib/core.js';
import { requireMember } from '../../services/organizations.js';
import { LABELS, usable } from '../../services/pay/providers.js';
import { checkInvoices } from '../../services/payments.js';
import { listInvoices } from '../../services/subscriptions.js';

export default handler(async request => {
  const { org } = await requireMember(request, ['owner', 'admin']);
  if (request.query.check === '1') await checkInvoices(org.organization_id, error);
  return {
    invoices: await listInvoices(org.organization_id),
    methods: usable('Plans').map(p => ({ code: p.code, name: LABELS[p.code], min: p.min, max: p.max ?? null })),
    bankInstructions: settings().bankInstructions ?? ''
  };
});
