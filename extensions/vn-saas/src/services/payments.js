import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { fail, one, pool, rows, text, tx, uuid } from '../lib/core.js';
import { draftForInvoice } from './einvoice.js';
import { cancelLinks, checkTarget, openLinks, startPayment } from './pay/links.js';
import { handPayment } from './pay/orders.js';
import { METHODS, PROVIDERS } from './pay/providers.js';
import { applyPaidInvoice } from './subscriptions.js';

/** Admin: tell payOS where to report payments. payOS calls the address once to test it, so it must be public. */
export async function registerWebhook(webhookUrl) {
  if (!URL.canParse(webhookUrl) || new URL(webhookUrl).protocol !== 'https:')
    fail(400, 'WEBHOOK_NEEDS_HTTPS', 'payOS needs a public https:// address');
  await PROVIDERS.payos.confirmWebhook(webhookUrl);
  return { webhookUrl };
}

/** ---------- Plan invoices ---------- */
export async function payInvoice(organizationId, invoiceUuid, method, ip) {
  const find = () =>
    one(pool, 'SELECT * FROM saas_invoice WHERE uuid = $1 AND organization_id = $2', [
      uuid(invoiceUuid),
      organizationId
    ]);
  const invoice = (await find()) ?? fail(404, 'NOT_FOUND');
  if (invoice.status !== 'open') fail(409, 'INVOICE_NOT_OPEN');
  const home = getBaseUrl();
  return startPayment({
    target: { invoice_id: invoice.invoice_id },
    use: 'Plans',
    code: text(method, 'method', 20),
    amount: Number(invoice.total),
    title: `Thanh toán gói dịch vụ ${invoice.uuid.slice(0, 8)}`,
    back: `${home}/account/organization?back=1`,
    ip,
    home,
    paid: async () => (await find()).status !== 'open'
  });
}
/** The customer came back from a gateway: ask now instead of waiting for the message. */
export async function checkInvoices(organizationId, onError) {
  for (const i of await rows(
    pool,
    `SELECT invoice_id FROM saas_invoice WHERE organization_id = $1 AND status = 'open'`,
    [organizationId]
  ))
    await checkTarget({ invoice_id: i.invoice_id }, { onError });
}

/** ---------- Recording money ----------
 * Each gateway reference counts once. Anything unexpected (wrong amount, closed invoice)
 * is kept with status "review" for a person to refund or match; it never changes a subscription.
 */
export const applyPayment = (
  { invoiceId, provider, reference, amount, code = null, manual = false, by = null, at = null, note = null },
  now = new Date()
) =>
  tx(async c => {
    const found = await one(c, 'SELECT subscription_id FROM saas_invoice WHERE invoice_id = $1', [invoiceId]);
    if (!found) fail(404, 'NOT_FOUND');
    const sub = await one(c, 'SELECT * FROM saas_subscription WHERE subscription_id = $1 FOR UPDATE', [
      found.subscription_id
    ]);
    const invoice = await one(c, 'SELECT * FROM saas_invoice WHERE invoice_id = $1 FOR UPDATE', [invoiceId]);
    // Staff confirmed it first and the gateway's own message came later: the same money.
    if (!manual && invoice.status === 'paid') {
      const hand = await c.query(
        `UPDATE saas_payment SET manual = false, reference = $4, order_code = $5, note = left('Xác nhận tay trước, mã ' || reference, 200)
      WHERE invoice_id = $1 AND provider = $2 AND manual AND status = 'applied' AND amount = $3 AND NOT EXISTS (SELECT 1 FROM saas_payment WHERE provider = $2 AND reference = $4 AND invoice_id IS DISTINCT FROM $1)`,
        [invoiceId, provider, amount, reference, code]
      );
      if (hand.rowCount) return 'matched';
    }
    const problem =
      invoice.status !== 'open'
        ? `invoice is ${invoice.status}`
        : amount !== Number(invoice.total)
          ? `expected ${invoice.total}`
          : null;
    const saved = await c.query(
      `INSERT INTO saas_payment (invoice_id, provider, reference, amount, status, note, order_code, manual, created_by, paid_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    ON CONFLICT (provider, reference) DO NOTHING`,
      [
        invoiceId,
        provider,
        reference,
        amount,
        problem ? 'review' : 'applied',
        problem ?? note,
        code,
        manual,
        by,
        at ?? now
      ]
    );
    if (!saved.rowCount) return 'duplicate';
    if (problem) return 'review';
    await c.query(`UPDATE saas_invoice SET status = 'paid', paid_at = $2 WHERE invoice_id = $1`, [invoiceId, now]);
    await draftForInvoice(c, invoiceId);
    await applyPaidInvoice(c, sub, invoice, now);
    return 'applied';
  });

/** Admin: money confirmed by hand, with the method it came through. */
export async function recordManualPayment(invoiceUuid, body, by = null) {
  const invoice =
    (await one(pool, 'SELECT invoice_id FROM saas_invoice WHERE uuid = $1', [uuid(invoiceUuid)])) ??
    fail(404, 'NOT_FOUND');
  const payment = handPayment(body, by);
  await checkTarget({ invoice_id: invoice.invoice_id }, { every: 0 });
  if (
    (await one(pool, 'SELECT status FROM saas_invoice WHERE invoice_id = $1', [invoice.invoice_id])).status === 'paid'
  )
    return { result: 'gateway' };
  const result = await applyPayment({ invoiceId: invoice.invoice_id, ...payment });
  if (result === 'applied') await cancelLinks(await openLinks({ invoice_id: invoice.invoice_id }));
  return { result };
}
export async function resolvePayment(id, body) {
  const r = await pool.query(
    `UPDATE saas_payment SET status = 'resolved', note = left(COALESCE(note, '') || ' / ' || $2, 200) WHERE payment_id = $1 AND status = 'review'`,
    [Number(id) || 0, text(body.note, 'note', 150)]
  );
  if (!r.rowCount) fail(404, 'NOT_FOUND');
}

/** ---------- The payments page ---------- */
const PAYMENT = `SELECT p.payment_id AS id, p.provider, p.reference, p.amount::float8 AS amount, p.status, p.note, p.manual, p.created_by AS "by", COALESCE(p.paid_at, p.created_at) AS at, p.created_at AS "createdAt",
  i.uuid AS "invoiceId", g.name AS organization, o.uuid AS "orderId", o.order_number AS "orderNumber"
  FROM saas_payment p LEFT JOIN saas_invoice i USING (invoice_id) LEFT JOIN saas_organization g USING (organization_id) LEFT JOIN "order" o ON o.order_id = p.order_id`;
const canRefund = p => ({ ...p, canRefund: !p.manual && PROVIDERS[p.provider]?.refunds === true });
export const paymentsToReview = async () =>
  (await rows(pool, `${PAYMENT} WHERE p.status = 'review' ORDER BY p.payment_id DESC LIMIT 200`)).map(canRefund);
export async function paymentsPage() {
  const [review, list, refunds, totals] = await Promise.all([
    paymentsToReview(),
    rows(pool, `${PAYMENT} WHERE p.status <> 'review' ORDER BY p.payment_id DESC LIMIT 200`),
    rows(
      pool,
      `SELECT r.refund_id AS id, r.ref, r.amount::float8 AS amount, r.status, r.note, r.created_at AS at, p.provider, o.uuid AS "orderId", o.order_number AS "orderNumber" FROM saas_refund r JOIN saas_payment p USING (payment_id) LEFT JOIN "order" o ON o.order_id = p.order_id ORDER BY (r.status = 'sending') DESC, r.refund_id DESC LIMIT 100`
    ),
    rows(
      pool,
      `SELECT provider, count(*)::int AS count, sum(amount)::float8 AS total FROM saas_payment WHERE status = 'applied' AND COALESCE(paid_at, created_at) > now() - interval '30 days' GROUP BY provider ORDER BY total DESC`
    )
  ]);
  return { review, list, refunds, totals, methods: METHODS };
}
