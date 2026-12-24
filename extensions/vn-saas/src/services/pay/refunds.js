import { recordRefund } from '@evershop/evershop/oms/services';
import { fail, HttpError, one, pool, rows } from '../../lib/core.js';
import { METHODS, PROVIDERS } from './providers.js';

const wait = ms =>
  new Promise(r => {
    setTimeout(r, ms);
  });
const finish = (id, status, r = {}) =>
  one(
    pool,
    `UPDATE saas_refund SET status = $2, done_at = now(), gateway_ref = COALESCE($3, gateway_ref), note = COALESCE($4, note) WHERE refund_id = $1 AND status = 'sending' RETURNING *`,
    [id, status, r.id ?? null, r.message?.slice(0, 300) ?? null]
  );
const FULL = `SELECT r.*, p.reference, p.provider, p.order_id, p.status AS payment_status, to_jsonb(l) AS link,
  NOT EXISTS (SELECT 1 FROM saas_refund x WHERE x.payment_id = r.payment_id AND x.refund_id < r.refund_id AND x.status = 'done') AS first
  FROM saas_refund r JOIN saas_payment p USING (payment_id) LEFT JOIN saas_payment_link l USING (order_code)`;
const full = async id => {
  const r = await one(pool, `${FULL} WHERE r.refund_id = $1`, [id]);
  if (r.link) r.link.created_at = new Date(r.link.created_at);
  return r;
};
const state = r => PROVIDERS[r.provider].refundState(r);

/** Sends money back through the gateway that took it. Returns only when the gateway confirmed it; otherwise says what happens next. */
export async function refundAtGateway(payment, amount, { by = null, note = 'Hoàn tiền' } = {}) {
  const p = PROVIDERS[payment.provider];
  if (payment.manual || !p?.refunds) fail(409, 'NO_GATEWAY_REFUND');
  if (!Number.isSafeInteger(amount) || amount < 1) fail(400, 'INVALID_INPUT', 'The amount must be whole đồng');
  const code = `RF${Date.now().toString(36).toUpperCase()}`;
  let row;
  try {
    row = await one(
      pool,
      `INSERT INTO saas_refund (payment_id, ref, amount, created_by) SELECT $1, $2, $3::bigint, $4 WHERE $3::bigint + (SELECT COALESCE(sum(amount), 0) FROM saas_refund WHERE payment_id = $1 AND status <> 'failed') <= (SELECT amount FROM saas_payment WHERE payment_id = $1) RETURNING refund_id`,
      [payment.payment_id, p.refundRef?.(code, new Date()) ?? code, amount, by]
    );
  } catch (e) {
    if (e.code === '23505')
      fail(409, 'REFUND_RUNNING', `${p.name} đang xử lý một lần hoàn tiền khác của giao dịch này`);
    throw e;
  }
  if (
    !row &&
    (await one(pool, `SELECT 1 FROM saas_refund WHERE payment_id = $1 AND status = 'sending'`, [payment.payment_id]))
  )
    fail(409, 'REFUND_RUNNING', `${p.name} đang xử lý một lần hoàn tiền khác của giao dịch này`);
  if (!row) fail(409, 'REFUND_TOO_MUCH', 'Số tiền hoàn lớn hơn số tiền còn lại của giao dịch');
  const r = await full(row.refund_id);
  let got;
  try {
    got = await p.refund({ ...r, note, by, full: amount === Number(payment.amount) });
  } catch (e) {
    // A broken connection leaves it open whether the money moved, so only a clear refusal counts as failed.
    got =
      e instanceof HttpError && e.code !== 'PAY_UNAVAILABLE'
        ? { state: 'failed', message: e.message }
        : { state: 'sending', message: e.message };
  }
  if (got.id) await pool.query('UPDATE saas_refund SET gateway_ref = $2 WHERE refund_id = $1', [r.refund_id, got.id]);
  for (let i = 0; got.state === 'sending' && i < 3; i += 1) {
    await wait(i ? 2000 : 700);
    try {
      got = { id: got.id, ...(await state(r)) };
    } catch {
      /* asked again below and by the cron */
    }
  }
  if (got.state === 'sending')
    fail(409, 'REFUND_RUNNING', `${p.name} đang xử lý. Hệ thống tự ghi nhận khi có kết quả, đừng hoàn lại lần nữa.`);
  await finish(r.refund_id, got.state, got);
  if (got.state === 'failed')
    fail(409, 'REFUND_FAILED', `${p.name} không hoàn tiền: ${got.message ?? 'không rõ lý do'}`);
  return { ref: r.ref, amount };
}

/** EverShop calls this when staff press Refund on an order. EverShop itself then records it. */
export async function refundHandler({ order, amount, transaction }) {
  const payment = await one(
    pool,
    `SELECT * FROM saas_payment WHERE order_id = $1 AND reference = $2 AND status = 'applied'`,
    [order.order_id, transaction.transaction_id]
  );
  if (!payment || payment.manual || !PROVIDERS[payment.provider]?.refunds)
    return { transactionId: `HAND-${Date.now()}`, amount, offline: true };
  const done = await refundAtGateway(payment, amount, { note: `Hoàn tiền đơn hàng ${order.order_number}` });
  return { transactionId: done.ref, amount: done.amount };
}
/** Money under "payments to check": send it back and close the case. */
export async function refundReview(id, by) {
  const p =
    (await one(pool, `SELECT * FROM saas_payment WHERE payment_id = $1 AND status = 'review'`, [Number(id) || 0])) ??
    fail(404, 'NOT_FOUND');
  await refundAtGateway(p, Number(p.amount), { by, note: 'Hoàn tiền thanh toán thừa' });
  await closeReview(p.payment_id, p.provider);
}
const closeReview = (id, provider) =>
  pool.query(
    `UPDATE saas_payment SET status = 'resolved', note = left(COALESCE(note, '') || ' / Đã hoàn qua ' || $2::text, 200) WHERE payment_id = $1 AND status = 'review'`,
    [id, METHODS[provider]]
  );

/** Puts a confirmed refund on the order. EverShop ignores one it already has. */
async function record(r) {
  if (r.payment_status === 'review') {
    await closeReview(r.payment_id, r.provider);
    return;
  }
  if (!r.order_id) return;
  const order = await one(pool, 'SELECT * FROM "order" WHERE order_id = $1', [r.order_id]);
  if (order) await recordRefund({ order, transactionId: r.ref, amount: Number(r.amount), currency: order.currency });
}
/** Staff looked it up at the gateway because the gateway would not say. */
export async function settleRefund(id, body, by) {
  const status = ['done', 'failed'].includes(body.result)
    ? body.result
    : fail(400, 'INVALID_INPUT', 'result must be done or failed');
  const row =
    (await finish(Number(id) || 0, status, {
      message: `${by} xác nhận: ${status === 'done' ? 'đã hoàn' : 'chưa hoàn'}`
    })) ?? fail(404, 'NOT_FOUND');
  if (status === 'done') await record(await full(row.refund_id));
}
/** Cron: results that came late, and confirmed refunds that never reached the order. */
export async function reconcileRefunds(onError = () => {}) {
  for (const { refund_id: id } of await rows(
    pool,
    `SELECT refund_id FROM saas_refund WHERE status = 'sending' AND created_at < now() - interval '30 seconds' ORDER BY refund_id LIMIT 100`
  )) {
    try {
      const got = await state(await full(id));
      if (got.state !== 'sending' && (await finish(id, got.state, got)) && got.state === 'done')
        await record(await full(id));
    } catch (e) {
      onError(e);
    }
  }
  const lost = await rows(
    pool,
    `SELECT r.refund_id FROM saas_refund r JOIN saas_payment p USING (payment_id) WHERE r.status = 'done' AND r.done_at BETWEEN now() - interval '7 days' AND now() - interval '1 minute'
    AND (p.status = 'review' OR (p.status = 'applied' AND p.order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM payment_transaction t WHERE t.payment_transaction_order_id = p.order_id AND t.transaction_id = r.ref)))`
  );
  for (const { refund_id: id } of lost)
    try {
      await record(await full(id));
    } catch (e) {
      onError(e);
    }
}
