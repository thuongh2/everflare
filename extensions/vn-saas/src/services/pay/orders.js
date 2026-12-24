import {
  addOrderActivityLog,
  addPaymentTransaction,
  cancelAbandonedOrder,
  markOrderPlaced,
  updatePaymentStatus
} from '@evershop/evershop/oms/services';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { commit, getConnection, rollback, startTransaction } from '@evershop/postgres-query-builder';
import { fail, integer, one, pool, rows, settings, text, uuid } from '../../lib/core.js';
import { cancelLinks, checkTarget, holdMinutes, openLinks, startPayment } from './links.js';
import { LABELS, METHODS, PROVIDERS, usable } from './providers.js';

/** Statuses that still wait for money. Everything else is paid, refunded or canceled. */
const UNPAID = /^(pending|cod_pending|bank_transfer_pending)$/;
export const isUnpaid = o => o.status !== 'canceled' && UNPAID.test(o.payment_status ?? '');
const load = id =>
  one(pool, 'SELECT * FROM "order" WHERE uuid = $1', [uuid(id)]).then(o => o ?? fail(404, 'NOT_FOUND'));

/**
 * Money for an order: from a gateway, or confirmed by hand. The method that really brought the money becomes the order's method.
 * Money that does not fit (wrong amount, canceled or already paid order) is kept with status "review" and never changes the order.
 */
export async function applyOrderPayment({
  orderId,
  provider,
  reference,
  amount,
  code = null,
  manual = false,
  by = null,
  at = null,
  note = null,
  accept = false
}) {
  const c = await getConnection(pool);
  try {
    await startTransaction(c);
    const o =
      (await one(c, 'SELECT * FROM "order" WHERE order_id = $1 FOR UPDATE', [orderId])) ?? fail(404, 'NOT_FOUND');
    // Staff confirmed it first and the gateway's own message came later: the same money, now with the real reference.
    if (!manual && !isUnpaid(o)) {
      const hand = await one(
        c,
        `SELECT * FROM saas_payment WHERE order_id = $1 AND provider = $2 AND manual AND status = 'applied' AND amount = $3 AND NOT EXISTS (SELECT 1 FROM saas_payment WHERE provider = $2 AND reference = $4 AND order_id <> $1)`,
        [orderId, provider, amount, reference]
      );
      if (hand) {
        await c.query(
          'UPDATE saas_payment SET manual = false, reference = $2, order_code = $3, note = $4 WHERE payment_id = $1',
          [hand.payment_id, reference, code, `Xác nhận tay trước, mã ${hand.reference}`.slice(0, 200)]
        );
        await c.query(
          `UPDATE payment_transaction SET transaction_id = $3, transaction_type = 'online' WHERE payment_transaction_order_id = $1 AND transaction_id = $2`,
          [orderId, hand.reference, reference]
        );
        await commit(c);
        return 'matched';
      }
    }
    const problem =
      o.status === 'canceled'
        ? 'Đơn đã hủy'
        : !isUnpaid(o)
          ? 'Đơn đã được thanh toán trước đó'
          : amount !== Math.round(Number(o.grand_total)) && !accept
            ? `Đơn cần ${Number(o.grand_total)}`
            : null;
    if (manual && problem) fail(409, 'ORDER_NOT_WAITING', problem);
    const saved = await one(
      c,
      `INSERT INTO saas_payment (order_id, order_code, provider, reference, amount, status, note, manual, created_by, paid_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (provider, reference) DO NOTHING RETURNING payment_id`,
      [
        orderId,
        code,
        provider,
        reference,
        amount,
        problem ? 'review' : 'applied',
        problem ?? note,
        manual,
        by,
        at ?? new Date()
      ]
    );
    if (!saved || problem) {
      await commit(c);
      return saved ? 'review' : 'duplicate';
    }
    await c.query('UPDATE "order" SET payment_method = $2, payment_method_name = $3 WHERE order_id = $1', [
      orderId,
      provider,
      METHODS[provider]
    ]);
    await addPaymentTransaction(
      c,
      orderId,
      amount,
      reference,
      manual ? 'offline' : 'online',
      'capture',
      note ? JSON.stringify({ note }) : null
    );
    await updatePaymentStatus(orderId, `${provider}_captured`, c);
    await addOrderActivityLog(
      orderId,
      `${manual ? `${by} xác nhận đã nhận` : 'Đã nhận'} ${amount.toLocaleString('vi-VN')} ₫ qua ${METHODS[provider]}. Mã giao dịch: ${reference}${note ? `. ${note}` : ''}`,
      false,
      c
    );
    await markOrderPlaced(orderId, c);
    await commit(c);
    return 'applied';
  } catch (e) {
    await rollback(c);
    throw e;
  }
}

/** ---------- The customer's side ---------- */
const bank = () => settings().bankInstructions?.trim() || '';
export const bankOn = () => settings().bankOrders === true && !!bank();
export async function payOrder(id, method, ip) {
  const o = await load(id);
  if (!isUnpaid(o)) fail(409, 'ORDER_NOT_WAITING');
  if (o.currency !== 'VND') fail(409, 'ORDER_NOT_VND');
  const home = getBaseUrl();
  return startPayment({
    target: { order_id: o.order_id },
    use: 'Orders',
    code: text(method, 'method', 20),
    amount: Math.round(Number(o.grand_total)),
    title: `Thanh toán đơn hàng ${o.order_number}`,
    back: `${home}/payment/${o.uuid}?back=1`,
    ip,
    home,
    paid: async () => !isUnpaid(await load(id))
  });
}
/** What the payment page shows. Whoever has the order's address sees only its number, total and state. */
export async function paymentPage(id, ask, onError) {
  let o = await load(id);
  if (ask && isUnpaid(o)) {
    await checkTarget({ order_id: o.order_id }, { onError });
    o = await load(id);
  }
  const total = Math.round(Number(o.grand_total));
  const last = await one(
    pool,
    'SELECT provider, status, note FROM saas_payment_link WHERE order_id = $1 ORDER BY order_code DESC LIMIT 1',
    [o.order_id]
  );
  const waiting = isUnpaid(o);
  return {
    number: o.order_number,
    total,
    state: waiting ? 'unpaid' : o.status === 'canceled' ? 'canceled' : 'paid',
    method: o.payment_method,
    last:
      waiting && last
        ? {
            code: last.provider,
            name: METHODS[last.provider],
            failed: last.status === 'closed' || !!last.note,
            message: last.note
          }
        : null,
    methods:
      waiting && o.currency === 'VND' ? usable('Orders', total).map(p => ({ code: p.code, name: LABELS[p.code] })) : [],
    bank:
      waiting && bank() && (o.payment_method === 'bank_transfer' || bankOn())
        ? { text: bank(), note: `DH${o.order_number}` }
        : null
  };
}

/** ---------- The staff's side ---------- */
export async function orderPayment(id) {
  const o = await load(id);
  const [payments, refunds, links] = await Promise.all([
    rows(
      pool,
      `SELECT payment_id AS id, provider, reference, amount::float8 AS amount, status, note, manual, created_by AS "by", COALESCE(paid_at, created_at) AS at FROM saas_payment WHERE order_id = $1 ORDER BY payment_id`,
      [o.order_id]
    ),
    rows(
      pool,
      `SELECT r.refund_id AS id, r.amount::float8 AS amount, r.status, r.note, r.created_at AS at, p.provider FROM saas_refund r JOIN saas_payment p USING (payment_id) WHERE p.order_id = $1 ORDER BY 1`,
      [o.order_id]
    ),
    rows(
      pool,
      `SELECT order_code::text AS id, provider, ref, status, note, created_at AS at, expires_at AS "expiresAt" FROM saas_payment_link WHERE order_id = $1 ORDER BY order_code DESC LIMIT 10`,
      [o.order_id]
    )
  ]);
  const paid = payments.find(p => p.status === 'applied');
  return {
    number: o.order_number,
    total: Math.round(Number(o.grand_total)),
    waiting: isUnpaid(o) && o.currency === 'VND',
    method: METHODS[o.payment_method] ? o.payment_method : 'bank_transfer',
    methods: METHODS,
    payments,
    refunds,
    links,
    payUrl: `${getBaseUrl()}/payment/${o.uuid}`,
    refundByHand: !!paid && (paid.manual || !PROVIDERS[paid.provider]?.refunds)
  };
}
const day = v => {
  if (v === undefined || v === null || v === '') return new Date();
  const d = new Date(`${v}:00+07:00`);
  return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v) && !Number.isNaN(+d) && +d < Date.now() + 300e3
    ? d
    : fail(400, 'INVALID_INPUT', 'paidAt is not valid');
};
/** The fields of a payment confirmed by hand, for orders and for plan invoices. */
export function handPayment(body, by) {
  const provider = Object.hasOwn(METHODS, body.method)
    ? body.method
    : fail(400, 'INVALID_INPUT', 'method is not supported');
  const reference = text(body.reference, 'reference', 90, { required: provider !== 'cod' }) ?? `CASH-${Date.now()}`;
  return {
    provider,
    reference,
    amount: integer(body.amount, 'amount', 1, 1e13),
    at: day(body.paidAt),
    note: text(body.note, 'note', 150, { required: false }),
    manual: true,
    by
  };
}
export async function confirmOrder(id, body, by) {
  const o = await load(id);
  const p = handPayment(body, by);
  if (!isUnpaid(o)) fail(409, 'ORDER_NOT_WAITING');
  if (o.currency !== 'VND') fail(409, 'ORDER_NOT_VND');
  // If the gateway already knows about the money, its own record is better than a typed one.
  await checkTarget({ order_id: o.order_id }, { every: 0 });
  if (!isUnpaid(await load(id))) return { result: 'gateway' };
  const accept = body.accept === true;
  if (p.amount !== Math.round(Number(o.grand_total))) {
    if (!accept) fail(409, 'AMOUNT_DIFFERS', `The order total is ${Number(o.grand_total)}`);
    if (!p.note) fail(400, 'NOTE_REQUIRED', 'Say why the amount differs');
  }
  const result = await applyOrderPayment({ orderId: o.order_id, ...p, accept });
  if (result === 'duplicate') fail(409, 'REFERENCE_USED');
  await cancelLinks(await openLinks({ order_id: o.order_id }));
  return { result };
}
export async function recheckOrder(id) {
  const o = await load(id);
  await checkTarget(
    { order_id: o.order_id },
    {
      every: 0,
      onError: e => {
        throw e;
      }
    }
  );
  return { paid: !isUnpaid(await load(id)) };
}

/** Cron: an order nobody paid goes back to stock, but never while a gateway link could still bring money. */
export async function cancelUnpaid(onError = () => {}) {
  const list = await rows(
    pool,
    `SELECT o.uuid FROM "order" o WHERE o.payment_status = 'pending' AND o.status <> 'canceled' AND o.placed_at IS NULL AND o.payment_method = ANY($1)
    AND o.created_at < now() - make_interval(mins => $2)
    AND NOT EXISTS (SELECT 1 FROM saas_payment_link l WHERE l.order_id = o.order_id AND (l.status <> 'closed' OR l.created_at > now() - make_interval(mins => $2)))
    AND NOT EXISTS (SELECT 1 FROM saas_payment p WHERE p.order_id = o.order_id AND p.status = 'review') LIMIT 100`,
    [Object.keys(PROVIDERS), holdMinutes()]
  );
  for (const o of list)
    try {
      await cancelAbandonedOrder(o.uuid, 'Khách chưa thanh toán trong thời gian giữ hàng');
    } catch (e) {
      onError(e);
    }
}
