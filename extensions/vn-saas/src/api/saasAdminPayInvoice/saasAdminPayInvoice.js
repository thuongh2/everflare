import { handler } from '../../lib/core.js';
import { recordManualPayment } from '../../services/payments.js';

export default handler(request =>
  recordManualPayment(request.params.invoice, request.body, request.getCurrentUser()?.email ?? null)
);
