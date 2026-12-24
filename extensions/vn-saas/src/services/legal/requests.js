import { randomInt } from 'node:crypto';
import { error } from '@evershop/evershop/lib/log';
import { addDays, email as asEmail, fail, integer, one, pool, rows, settings, text, uuid } from '../../lib/core.js';
import { mailReady, sendMail } from '../mail.js';
import { origin } from './consent.js';
import { shop } from './shop.js';

/** Days to finish, and how many days one extension may add. Personal data: Decree 356/2025, article 5. */
export const KINDS = {
  access: { label: 'Xem hoặc nhận bản sao dữ liệu cá nhân', days: 10, more: 10 },
  correct: { label: 'Sửa dữ liệu cá nhân', days: 10, more: 10 },
  restrict: { label: 'Rút đồng ý, hạn chế hoặc phản đối xử lý dữ liệu', days: 15, more: 15 },
  delete: { label: 'Xóa dữ liệu cá nhân', days: 20, more: 20 },
  complaint: { label: 'Khiếu nại về đơn hàng, sản phẩm, dịch vụ', days: () => settings().complaintDays, more: 15 },
  report: { label: 'Báo hàng hóa, nội dung vi phạm pháp luật', days: 1, more: 0 }
};
const daysOf = kind => (typeof KINDS[kind].days === 'function' ? KINDS[kind].days() : KINDS[kind].days);
export const kindList = () => Object.entries(KINDS).map(([id, k]) => ({ id, label: k.label, days: daysOf(id) }));

/** Working days on the Vietnamese calendar, weekends skipped. Public holidays are not known here, so the date shown is never too late. */
export function addWorkingDays(from, n) {
  let d = new Date(from);
  for (let left = n; left > 0;) {
    d = addDays(d, 1);
    const day = new Date(+d + 7 * 3600e3).getUTCDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  return d;
}
const vn = d =>
  new Date(d).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
const code = () => `YC-${Array.from({ length: 8 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')}`;

export async function openRequest(body, { customer, request } = {}, now = new Date()) {
  if (!Object.hasOwn(KINDS, body.kind ?? '')) fail(400, 'INVALID_INPUT', 'kind is not supported');
  const v = {
    name: text(customer?.full_name || body.name, 'name', 150),
    email: customer?.email ?? asEmail(body.email),
    phone: text(body.phone, 'phone', 30, { required: false }),
    order: text(body.order, 'order', 50, { required: false }),
    body: text(body.body, 'body', 4000)
  };
  const { ip } = origin(request);
  const { n } = await one(
    pool,
    `SELECT count(*)::int n FROM vn_request WHERE (ip = $1 OR lower(email) = lower($2)) AND created_at > now() - interval '1 hour'`,
    [ip, v.email]
  );
  if (n >= 5) fail(429, 'TOO_MANY_REQUESTS');
  const r = await one(
    pool,
    `INSERT INTO vn_request (code, kind, name, email, phone, order_number, body, customer_id, ip, created_at, reply_due, due) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
    [
      code(),
      body.kind,
      v.name,
      v.email,
      v.phone,
      v.order,
      v.body,
      customer?.customer_id ?? null,
      ip,
      now,
      body.kind === 'report' ? addDays(now, 1) : addWorkingDays(now, 2),
      addDays(now, daysOf(body.kind))
    ]
  );
  await pool.query(`SELECT notify_add('data_request', $1)`, [r.request_id]);
  // The receipt is the first reply the law asks for, so the clock for it stops only when the mail really left.
  if (mailReady()) {
    try {
      await sendMail({
        to: r.email,
        subject: `Đã nhận yêu cầu ${r.code}`,
        text: `Chào ${r.name},\n\nCửa hàng đã nhận yêu cầu của bạn lúc ${now.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}.\n\nMã: ${r.code}\nLoại: ${KINDS[r.kind].label}\nHạn xử lý: ${vn(r.due)}\n\nChúng tôi có thể liên hệ để xác minh bạn là chủ dữ liệu hoặc chủ đơn hàng trước khi làm. Nếu bạn không gửi yêu cầu này, xin báo lại qua ${shop().email || 'website'}.`
      });
      await pool.query('UPDATE vn_request SET replied_at = $2 WHERE request_id = $1', [r.request_id, now]);
    } catch (e) {
      error(e);
    }
  }
  return { code: r.code, due: r.due, mailed: mailReady() };
}
const FIELDS = `uuid AS id, code, kind, name, email, phone, order_number AS "order", body, status, created_at AS "at", reply_due AS "replyDue", due, replied_at AS "repliedAt", extended_why AS "extendedWhy", closed_at AS "closedAt", answer, handled_by AS "handledBy", customer_id IS NOT NULL AS "member"`;
export const listRequests = async () =>
  (
    await rows(
      pool,
      `SELECT ${FIELDS} FROM vn_request ORDER BY status IN ('done','refused'), CASE WHEN status IN ('done','refused') THEN NULL ELSE LEAST(due, CASE WHEN replied_at IS NULL THEN reply_due ELSE due END) END, request_id DESC LIMIT 300`
    )
  ).map(r => ({ ...r, label: KINDS[r.kind].label, more: r.extendedWhy ? 0 : KINDS[r.kind].more }));
export const requestsOf = customer =>
  rows(
    pool,
    `SELECT code, kind, status, created_at AS "at", due, answer FROM vn_request WHERE customer_id = $1 ORDER BY request_id DESC`,
    [customer.customer_id]
  );
/** Looked up by code and email together, so a code alone reveals nothing. */
export async function trackRequest(body) {
  const r = await one(
    pool,
    `SELECT code, kind, status, created_at AS "at", due, answer FROM vn_request WHERE code = upper($1) AND lower(email) = lower($2)`,
    [text(body.code, 'code', 20), asEmail(body.email)]
  );
  return r ? { ...r, label: KINDS[r.kind].label } : fail(404, 'REQUEST_NOT_FOUND');
}
/** `do`: reply (already contacted the person), extend, close. */
export async function handleRequest(id, body, who, now = new Date()) {
  const r = await one(pool, 'SELECT * FROM vn_request WHERE uuid = $1', [uuid(id)]);
  if (!r) fail(404, 'NOT_FOUND');
  if (['done', 'refused'].includes(r.status)) fail(409, 'ALREADY_PROCESSED');
  if (body.do === 'reply') {
    await pool.query(
      `UPDATE vn_request SET replied_at = COALESCE(replied_at, $2), status = 'working', handled_by = $3 WHERE request_id = $1 AND status IN ('new','working')`,
      [r.request_id, now, who]
    );
    return null;
  }
  const say = text(body.answer, 'answer', 4000);
  let message;
  if (body.do === 'extend') {
    const max = KINDS[r.kind].more;
    if (!max || r.extended_why) fail(409, 'CANNOT_EXTEND');
    const days = integer(body.days, 'days', 1, max);
    const x = await one(
      pool,
      `UPDATE vn_request SET due = due + make_interval(days => $2), extended_why = $3, replied_at = COALESCE(replied_at, $4), status = 'working', handled_by = $5 WHERE request_id = $1 AND extended_why IS NULL AND status IN ('new','working') RETURNING due`,
      [r.request_id, days, say, now, who]
    );
    if (!x) fail(409, 'CANNOT_EXTEND');
    message = `Yêu cầu ${r.code} cần thêm thời gian. Hạn mới: ${vn(x.due)}.\n\nLý do: ${say}`;
  } else if (['done', 'refused'].includes(body.do)) {
    const x = await one(
      pool,
      `UPDATE vn_request SET status = $2, answer = $3, closed_at = $4, replied_at = COALESCE(replied_at, $4), handled_by = $5 WHERE request_id = $1 AND status IN ('new','working') RETURNING 1`,
      [r.request_id, body.do, say, now, who]
    );
    if (!x) fail(409, 'ALREADY_PROCESSED');
    message = `Yêu cầu ${r.code} ${body.do === 'done' ? 'đã được xử lý' : 'không thực hiện được'}.\n\n${say}`;
  } else fail(400, 'INVALID_INPUT', 'do is not valid');
  if (!mailReady()) return { mailed: false };
  try {
    await sendMail({ to: r.email, subject: `Trả lời yêu cầu ${r.code}`, text: `Chào ${r.name},\n\n${message}` });
    return { mailed: true };
  } catch (e) {
    error(e);
    return { mailed: false };
  }
}
/** Open requests that need a reply or an end within 24 hours. */
export const SOON = `status IN ('new','working') AND LEAST(due, CASE WHEN replied_at IS NULL THEN reply_due ELSE due END) < now() + interval '24 hours'`;
