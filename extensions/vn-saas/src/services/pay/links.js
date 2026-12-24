import { addDays, fail, HttpError, one, pool, rows, settings } from '../../lib/core.js';
import { applyPayment } from '../payments.js';
import { applyOrderPayment } from './orders.js';
import { isReady, provider, PROVIDERS, usable } from './providers.js';

const MINUTE = 60e3;
const LIVE = `status <> 'closed'`;
const close = (code, note = null) =>
  pool.query(
    `UPDATE saas_payment_link SET status = 'closed', checked_at = now(), note = COALESCE($2, note) WHERE order_code = $1`,
    [code, note?.slice(0, 300) ?? null]
  );

/** Writes down what a gateway said about one link. Safe to repeat: each gateway reference counts once. */
export async function settle(link, result) {
  const out = [];
  for (const p of result.payments) {
    const payment = {
      provider: link.provider,
      reference: p.reference,
      amount: p.amount,
      code: link.order_code,
      at: p.at
    };
    out.push(
      link.order_id
        ? await applyOrderPayment({ orderId: link.order_id, ...payment })
        : await applyPayment({ invoiceId: link.invoice_id, ...payment })
    );
  }
  const over = Date.now() - link.expires_at;
  // MoMo has no expiry we can set, so it gets a day to say that the link has ended.
  const ended = over > (PROVIDERS[link.provider].slow ? 1440 : 10) * MINUTE;
  if (result.state === 'paid' || (result.state === 'failed' && result.final) || ended)
    await close(link.order_code, result.state === 'paid' ? null : result.message);
  else
    await pool.query(
      'UPDATE saas_payment_link SET checked_at = now(), note = COALESCE($2, note) WHERE order_code = $1',
      [link.order_code, result.state === 'failed' ? (result.message ?? 'Chưa thanh toán được').slice(0, 300) : null]
    );
  return out;
}
/** Asks the gateway about a link. This, not the browser coming back, decides whether money arrived. */
export const check = async link => settle(link, await provider(link.provider).query(link));

/** `target`: { order_id } or { invoice_id }. `quiet`: a gateway that does not answer must not stop the page. */
export async function checkTarget(target, { every = 3, onError = () => {} } = {}) {
  const [column, id] = Object.entries(target)[0];
  const list = await rows(
    pool,
    `UPDATE saas_payment_link SET checked_at = now() WHERE ${column === 'order_id' ? 'order_id' : 'invoice_id'} = $1 AND ${LIVE} AND (checked_at IS NULL OR checked_at < now() - make_interval(secs => $2)) RETURNING *`,
    [id, every]
  );
  for (const link of list)
    try {
      if (isReady(provider(link.provider))) await check(link);
    } catch (e) {
      onError(e);
    }
}

/** One code per attempt: milliseconds, so it stays unique at the gateway even after the database is reset. */
async function newLink({ order_id: order = null, invoice_id: invoice = null }, p, amount, minutes) {
  for (let code = Date.now(); ; code += 1) {
    const at = new Date();
    const short = `EV${code.toString(36).toUpperCase()}`;
    const ref = p.code === 'payos' ? String(code) : (p.ref?.(short, at) ?? short);
    const row = await one(
      pool,
      `INSERT INTO saas_payment_link (order_code, provider, ref, order_id, invoice_id, amount, created_at, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING *`,
      [code, p.code, ref, order, invoice, amount, at, addDays(at, minutes / 1440)]
    );
    if (row) return row;
  }
}
/**
 * Where to send the customer to pay. `paid()` tells whether the target was paid meanwhile.
 * An earlier link that still works is used again; a payOS link for another choice is canceled so nobody pays twice.
 */
export async function startPayment({ target, use, code, amount, title, back, ip, home, paid }) {
  const p = usable(use, amount).find(x => x.code === code) ?? fail(409, 'PAY_METHOD_OFF');
  await checkTarget(target, { every: 0 });
  if (await paid()) return { paid: true };
  const [column, id] = Object.entries(target)[0];
  const open = await rows(
    pool,
    `SELECT * FROM saas_payment_link WHERE ${column === 'order_id' ? 'order_id' : 'invoice_id'} = $1 AND ${LIVE}`,
    [id]
  );
  const same = open.find(
    l => l.provider === code && l.checkout_url && Number(l.amount) === amount && l.expires_at - Date.now() > 2 * MINUTE
  );
  if (same) return { url: same.checkout_url, expiresAt: same.expires_at, ref: same.ref };
  await cancelLinks(open.filter(l => l.provider !== code));
  const minutes = p.exactMinutes ?? (use === 'Plans' ? 1440 : 15);
  const link = await newLink(target, p, amount, minutes);
  try {
    const d = await p.create(link, {
      back,
      notify: `${home}/api/saas/pay/ipn/${code}`,
      title,
      ip,
      seconds: minutes * 60
    });
    await pool.query(
      `UPDATE saas_payment_link SET status = 'open', link_id = $2, checkout_url = $3, qr_code = $4 WHERE order_code = $1`,
      [link.order_code, d.id?.slice(0, 100) ?? null, d.url, d.qr ?? null]
    );
    return { url: d.url, expiresAt: link.expires_at, ref: link.ref };
  } catch (e) {
    // A gateway that refused has no link. After a broken connection it might have one, so the cron keeps asking.
    if (e.code !== 'PAY_UNAVAILABLE') await close(link.order_code, e.message);
    throw e;
  }
}
/** Only payOS lets a shop cancel a link. */
export async function cancelLinks(links) {
  for (const l of links)
    if (PROVIDERS[l.provider].cancel && l.checkout_url)
      try {
        await PROVIDERS[l.provider].cancel(l);
        await close(l.order_code);
      } catch {
        /* the cron asks again */
      }
}
export const openLinks = target => {
  const [column, id] = Object.entries(target)[0];
  return rows(
    pool,
    `SELECT * FROM saas_payment_link WHERE ${column === 'order_id' ? 'order_id' : 'invoice_id'} = $1 AND ${LIVE}`,
    [id]
  );
};

/** ---------- What gateways send us. Each expects its own answer, and repeats the call without it. ---------- */
const VNPAY = {
  ok: ['00', 'Confirm Success'],
  missing: ['01', 'Order not found'],
  done: ['02', 'Order already confirmed'],
  amount: ['04', 'Invalid amount'],
  signature: ['97', 'Invalid signature'],
  error: ['99', 'Unknown error']
};
const ANSWERS = {
  vnpay: k => [200, { RspCode: VNPAY[k][0], Message: VNPAY[k][1] }],
  momo: k =>
    k === 'signature' ? [400, { message: 'Invalid signature' }] : k === 'error' ? [500, { message: 'Error' }] : [204],
  zalopay: k => [
    200,
    k === 'signature'
      ? { return_code: -1, return_message: 'mac not equal' }
      : k === 'error'
        ? { return_code: 0, return_message: 'try again' }
        : { return_code: 1, return_message: 'success' }
  ],
  payos: k =>
    k === 'signature' ? [400, { success: false }] : k === 'error' ? [500, { success: false }] : [200, { success: true }]
};
export async function receive(code, request, onError) {
  const p = provider(code);
  const answer = ANSWERS[code];
  try {
    const got = await p.read(request);
    const link =
      got.ref && (await one(pool, 'SELECT * FROM saas_payment_link WHERE provider = $1 AND ref = $2', [code, got.ref]));
    // payOS sends a sample order when the address is registered; it is not ours and needs no work.
    if (!link) return answer('missing');
    if (code === 'vnpay' && got.amount !== Number(link.amount)) return answer('amount');
    if (got.state === 'open' && !got.payments.length) return answer('ok');
    const out = await settle(link, got);
    return answer(out.length && out.every(x => x === 'duplicate') ? 'done' : 'ok');
  } catch (e) {
    if (e instanceof HttpError && e.code === 'BAD_SIGNATURE') return answer('signature');
    onError(e);
    return answer('error');
  }
}

/** Cron: ask about links whose message may have been lost, often at first and then less. */
export async function reconcile(onError = () => {}) {
  const list = await rows(
    pool,
    `SELECT * FROM saas_payment_link WHERE ${LIVE} AND created_at < now() - interval '1 minute'
    AND (checked_at IS NULL OR checked_at < now() - CASE WHEN created_at > now() - interval '20 minutes' THEN interval '55 seconds' WHEN created_at > now() - interval '2 hours' THEN interval '5 minutes' ELSE interval '30 minutes' END)
    ORDER BY checked_at NULLS FIRST LIMIT 200`
  );
  for (const link of list) {
    if (!PROVIDERS[link.provider] || !isReady(PROVIDERS[link.provider])) continue;
    try {
      await check(link);
    } catch (e) {
      await pool.query('UPDATE saas_payment_link SET checked_at = now() WHERE order_code = $1', [link.order_code]);
      onError(e);
      // Nobody can pay it any more and the gateway keeps refusing to talk about it.
      if (e.code === 'PAY_REJECTED' && link.expires_at < addDays(new Date(), -3))
        await close(link.order_code, e.message);
    }
  }
}
export const holdMinutes = () => settings().payHoldMinutes;
