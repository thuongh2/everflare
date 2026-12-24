import { createHash, randomBytes } from 'node:crypto';
import { error as logError } from '@evershop/evershop/lib/log';
import { pool } from '@evershop/evershop/lib/postgres';
import { getConfig } from '@evershop/evershop/lib/util/getConfig';
import { getSettingSync } from '@evershop/evershop/setting/services';

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message);
    Object.assign(this, { status, code });
  }
}
export const fail = (status, code, message) => {
  throw new HttpError(status, code, message);
};

export const DEFAULTS = {
  renewalLeadDays: 7,
  graceDays: 7,
  usageDueDays: 7,
  incompleteDays: 3,
  seatsWithoutPlan: 1,
  orderRetentionYears: 10,
  einvoiceMode: 'draft',
  orderVatRate: '',
  aiProvider: 'openrouter',
  aiAdminEnabled: true,
  aiShopEnabled: false,
  aiShopDailyLimit: 300,
  aiShopNote: '',
  mcpEnabled: false,
  payosOrders: false,
  payosPlans: true,
  vnpayOrders: false,
  vnpayPlans: false,
  vnpayLive: false,
  momoOrders: false,
  momoPlans: false,
  momoLive: false,
  zalopayOrders: false,
  zalopayPlans: false,
  zalopayLive: false,
  bankOrders: false,
  payHoldMinutes: 60,
  smtpPort: 587,
  complaintDays: 7,
  loginLogMonths: 12,
  telegramChats: [],
  zaloChats: [],
  zaloMonthlyLimit: 3000,
  notifyEvents: Object.fromEntries(
    [
      'order_new',
      'order_paid',
      'order_canceled',
      'delivery_failed',
      'order_returned',
      'message_new',
      'payment_review',
      'einvoice_problem',
      'ai_approval',
      'flow_failed',
      'data_request',
      'legal_deadline',
      'deletion_request'
    ].map(e => [e, ['telegram', 'zalo']])
  )
};
/** What was saved on the admin settings screen. Cron processes refresh it before every job. */
export const saved = () => getSettingSync('vnSaas', {});
/** Defaults, then "saas" in config/default.json, then the admin settings screen. */
export const settings = () => ({ ...DEFAULTS, ...getConfig('saas', {}), ...saved() });

/** One transaction on one connection. */
export async function tx(work) {
  const c = await pool.connect();
  let broken;
  try {
    await c.query('BEGIN');
    const out = await work(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    try {
      await c.query('ROLLBACK');
    } catch (r) {
      broken = r;
    }
    throw e;
  } finally {
    c.release(broken);
  }
}
export const rows = async (c, sql, args = []) => (await c.query(sql, args)).rows;
export const one = async (c, sql, args = []) => (await c.query(sql, args)).rows[0] ?? null;
export { pool };

export const hash = value => createHash('sha256').update(value).digest('hex');
export const secret = prefix => prefix + randomBytes(24).toString('hex');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const uuid = value => (UUID.test(value ?? '') ? value : fail(404, 'NOT_FOUND'));
export function text(value, field, max, { required = true } = {}) {
  if (value === undefined || value === null || value === '') {
    return required ? fail(400, 'INVALID_INPUT', `${field} is required`) : null;
  }
  if (typeof value !== 'string' || !value.trim() || value.length > max)
    fail(400, 'INVALID_INPUT', `${field} must be text, up to ${max} characters`);
  return value.trim();
}
export function email(value, field = 'email') {
  const v = text(value, field, 255).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : fail(400, 'INVALID_INPUT', `${field} is not a valid email`);
}
export const integer = (value, field, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : fail(400, 'INVALID_INPUT', `${field} must be a whole number from ${min} to ${max}`);

const DAY = 86400e3;
const VN = 7 * 3600e3;
export const addDays = (date, days) => new Date(+date + days * DAY);
/** Month arithmetic on the Vietnamese calendar; 31 January + 1 month is the last day of February. */
export function addMonths(date, months) {
  const d = new Date(+date + VN);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
  return new Date(+d - VN);
}
/** The first billing date after `from`, always counted from the anchor so month ends do not drift. */
export function nextPeriodEnd(anchor, from, interval) {
  const step = interval === 'year' ? 12 : 1;
  let n = step;
  while (addMonths(anchor, n) <= from) n += step;
  return addMonths(anchor, n);
}

/** Wrap an API function: return data, or throw HttpError. */
export const handler = fn => async (request, response, next) => {
  try {
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    // A JSON content type forces a CORS preflight, so another site cannot post with the visitor's cookie.
    if (hasBody && !request.is('application/json')) fail(415, 'JSON_REQUIRED', 'Send Content-Type: application/json');
    const data = await fn(request);
    response.status(200).json({ data: data ?? null });
  } catch (e) {
    if (!(e instanceof HttpError)) logError(e);
    const status = e instanceof HttpError ? e.status : 500;
    response.status(status).json({
      error: {
        status,
        code: e instanceof HttpError ? e.code : 'INTERNAL_ERROR',
        message: status === 500 ? 'Internal error' : e.message
      }
    });
  }
};
