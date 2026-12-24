import { error } from '@evershop/evershop/lib/log';
import { fail, pool, rows, settings } from '../../lib/core.js';
import { origin } from './consent.js';

export const logLogin = (entry, request) => {
  const o = origin(request);
  return pool
    .query(
      'INSERT INTO vn_login_log (kind, account_id, email, event, method, ip, port, user_agent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        entry.kind,
        entry.id ?? null,
        typeof entry.email === 'string' ? entry.email.slice(0, 255) : null,
        entry.event,
        entry.method ?? 'password',
        o.ip,
        o.port,
        o.agent
      ]
    )
    .catch(error);
};
/** Middleware for EverShop's own sign-in and sign-out addresses. The outcome is known when the answer is sent. */
export const watchLogin = (kind, event, method) => (request, response, next) => {
  const who =
    event === 'logout' ? (kind === 'admin' ? request.getCurrentUser?.() : request.getCurrentCustomer?.()) : null;
  const email = who?.email ?? request.body?.email;
  if (event === 'logout' && !who) {
    next();
    return;
  }
  response.on('finish', () => {
    logLogin(
      {
        kind,
        email,
        id: who?.admin_user_id ?? who?.customer_id,
        event: event === 'login' && response.statusCode >= 400 ? 'failed' : event,
        method
      },
      request
    );
  });
  next();
};
const QUERY = `SELECT l.login_id::float8 AS id, l.at, l.kind, l.event, l.method, l.email, l.ip, l.port, l.user_agent AS "agent" FROM vn_login_log l`;
export const listLogins = () => rows(pool, `${QUERY} ORDER BY login_id DESC LIMIT 200`);

const cell = v => {
  const s = v instanceof Date ? v.toISOString() : String(v ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
/** A file for an authority that asks: one account or one IP, or a period. */
export async function exportLogins({ search, from, to }) {
  const day = v =>
    v
      ? /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
        ? v
        : fail(400, 'INVALID_INPUT', 'Dates must look like 2026-12-31')
      : null;
  const list = await rows(
    pool,
    `${QUERY} WHERE ($1::text IS NULL OR lower(l.email) = lower($1) OR l.ip = $1) AND ($2::date IS NULL OR l.at >= ($2::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') AND ($3::date IS NULL OR l.at < ($3::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh') ORDER BY login_id LIMIT 100000`,
    [typeof search === 'string' && search.trim() ? search.trim() : null, day(from), day(to)]
  );
  return {
    rows: list.length,
    csv: `\uFEFF${[['Thời gian (UTC)', 'Loại', 'Sự kiện', 'Cách', 'Tài khoản', 'IP', 'Cổng nguồn', 'Thiết bị'], ...list.map(l => [l.at, l.kind, l.event, l.method, l.email, l.ip, l.port, l.agent])].map(r => r.map(cell).join(',')).join('\r\n')}`
  };
}
export const forgetOldLogins = () =>
  pool.query(
    `DELETE FROM vn_login_log WHERE at < now() - make_interval(months => GREATEST(12, $1::int)) - interval '1 day'`,
    [settings().loginLogMonths]
  );
