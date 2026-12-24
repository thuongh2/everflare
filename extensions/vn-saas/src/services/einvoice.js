import { resolveRegionName } from '@evershop/evershop/lib/address/regions';
import { email, fail, one, pool, rows, settings, text } from '../lib/core.js';
import { credential } from './config.js';

/**
 * Paid subscription invoice or paid product order -> a draft here -> a person checks it -> "Issue" sends it to Xinvoice.
 * Nothing reaches Xinvoice before that click, unless "issue at once" is chosen in the settings.
 */
const RATE_CODES = [429, 503];
export const VAT = ['0%', '5%', '8%', '10%', 'KCT', 'KKKNT'];
const REVIEWABLE = ['draft', 'error', 'needs_review', 'skipped'];
export const orderIsPaid = status => status === 'paid' || /_captured$/.test(status ?? '');
let token = null;
let expires = 0;
let tokenFor = '';
const base = () => credential('xinvoiceUrl') || 'https://openapi.casso.vn';

class XinvoiceError extends Error {
  /** rejected = Xinvoice answered and did not do the work, so trying again cannot create a second invoice. */
  constructor(message, rejected, retry) {
    super(message);
    Object.assign(this, { rejected, retry });
  }
}
async function login() {
  const [appId, appSecret] = ['xinvoiceAppId', 'xinvoiceAppSecret'].map(credential);
  const owner = `${base()} ${appId} ${appSecret}`; // a token must not outlive a change of account
  if (token && tokenFor === owner && Date.now() < expires - 60e3) return;
  try {
    const res = await fetch(`${base()}/oauth/token`, {
      method: 'POST',
      signal: AbortSignal.timeout(20e3),
      body: new URLSearchParams({ app_id: appId, app_secret: appSecret })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const t = await res.json();
    token = t.access_token;
    tokenFor = owner;
    expires = Date.now() + (t.expires_in || 900) * 1000;
  } catch (e) {
    throw new XinvoiceError(`Login failed: ${e.message}`, true, true);
  }
}
async function call(method, path, body) {
  await login();
  let res;
  let out;
  try {
    res = await fetch(`${base()}/xinvoice/v1${path}`, {
      method,
      signal: AbortSignal.timeout(30e3),
      headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body && JSON.stringify(body)
    });
    out = await res.json();
  } catch (e) {
    throw new XinvoiceError(`No clear answer: ${e.message}`, false, false);
  }
  if (res.ok) return out.data;
  if (res.status === 401) token = null;
  throw new XinvoiceError(
    `${out.code ?? res.status} ${JSON.stringify(out.fields ?? '')}`,
    res.status < 500 || res.status === 503,
    res.status === 401 || RATE_CODES.includes(res.status)
  );
}

/** ---------- Creating drafts ---------- */
const firstStatus = () => (settings().einvoiceMode === 'issue' ? 'pending' : 'draft');
export const draftForInvoice = (c, invoiceId) =>
  c.query('INSERT INTO saas_einvoice (invoice_id, status) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
    invoiceId,
    firstStatus()
  ]);
/** Runs inside the payment's own transaction. The savepoint keeps a problem here from undoing the customer's payment. */
export async function draftForOrder(c, orderId, onError = () => {}) {
  await c.query('SAVEPOINT vn_einvoice');
  try {
    await c.query(
      `INSERT INTO saas_einvoice (order_id, status) SELECT order_id, $2 FROM "order" WHERE order_id = $1 AND currency = 'VND' AND grand_total > 0 ON CONFLICT DO NOTHING`,
      [orderId, firstStatus()]
    );
    await c.query('RELEASE SAVEPOINT vn_einvoice');
  } catch (e) {
    await c.query('ROLLBACK TO SAVEPOINT vn_einvoice');
    onError(e);
  }
}
/** Admin: a draft for an order that was paid before this feature existed. */
export async function draftForOrderNumber(body) {
  const order = await one(pool, 'SELECT * FROM "order" WHERE order_number = $1', [
    text(body.orderNumber, 'orderNumber', 100).replace(/^#/, '')
  ]);
  if (!order) fail(404, 'ORDER_NOT_FOUND');
  if (!orderIsPaid(order.payment_status)) fail(409, 'ORDER_NOT_PAID');
  if (order.currency !== 'VND') fail(409, 'ORDER_NOT_VND');
  const r = await pool.query(`INSERT INTO saas_einvoice (order_id) VALUES ($1) ON CONFLICT DO NOTHING`, [
    order.order_id
  ]);
  if (!r.rowCount) fail(409, 'EINVOICE_EXISTS');
}

/** ---------- What is on the invoice ---------- */
const rateValue = rate => (parseFloat(String(rate).replace('KHAC:', '')) || 0) / 100;
const rateName = percent => (VAT.includes(`${percent}%`) ? `${percent}%` : `KHAC:${percent}%`);
/** VND has no decimals. `gross` lines already include VAT, so take the net amount whose VAT brings it back to what was paid. */
function amounts(line) {
  const r = rateValue(line.vatRate);
  if (line.net !== undefined) {
    const vat = Math.round(line.net * r);
    return { net: line.net, vat, total: line.net + vat };
  }
  const guess = Math.round(line.gross / (1 + r));
  const net = [guess, guess - 1, guess + 1].find(n => n + Math.round(n * r) === line.gross) ?? guess;
  const vat = Math.round(net * r);
  return { net, vat, total: net + vat };
}
const variant = json => {
  try {
    return JSON.parse(json)
      .map(o => o.option_text)
      .filter(Boolean)
      .join(', ');
  } catch {
    return '';
  }
};

async function source(row) {
  if (row.invoice_id) {
    const i = await one(pool, 'SELECT * FROM saas_invoice WHERE invoice_id = $1', [row.invoice_id]);
    const org = await one(pool, 'SELECT * FROM saas_organization WHERE organization_id = $1', [i.organization_id]);
    return {
      kind: 'subscription',
      reference: `SAAS-${i.invoice_id}`,
      uuid: i.uuid,
      paid: Number(i.total),
      paidOk: i.status === 'paid',
      fixedVat: true,
      buyer: org.tax_code
        ? { companyName: org.legal_name, taxCode: org.tax_code }
        : { buyerName: org.name.slice(0, 100) },
      address: org.address,
      email: org.invoice_email,
      lines: i.lines.map(l => ({
        key: '',
        name: l.description,
        unit: 'gói',
        quantity: 1,
        net: l.amount,
        vatRate: i.vat_rate
      }))
    };
  }
  const o = await one(pool, 'SELECT * FROM "order" WHERE order_id = $1', [row.order_id]);
  const items = await rows(pool, 'SELECT * FROM order_item WHERE order_item_order_id = $1 ORDER BY order_item_id', [
    row.order_id
  ]);
  const a = await one(pool, 'SELECT * FROM order_address WHERE order_address_id = COALESCE($1::int, $2::int)', [
    o.billing_address_id,
    o.shipping_address_id
  ]);
  const region =
    a?.administrative_area &&
    (await resolveRegionName(a.country, 'administrative_area', a.administrative_area, 'vi').catch(() => null));
  const unset = settings().orderVatRate ?? '';
  const rate = percent => (Number(percent) > 0 ? rateName(Number(percent)) : unset);
  return {
    kind: 'order',
    reference: `DH-${o.order_number}`,
    orderNumber: o.order_number,
    uuid: o.uuid,
    paid: Math.round(Number(o.grand_total)),
    paidOk: orderIsPaid(o.payment_status),
    fixedVat: false,
    buyer: { buyerName: (o.customer_full_name || a?.recipient || '').slice(0, 100) },
    address:
      a &&
      [a.address_line_1, a.address_line_2, a.dependent_locality, a.locality, region ?? a.administrative_area]
        .filter(Boolean)
        .join(', '),
    email: o.customer_email,
    lines: [
      ...items.map(i => ({
        key: '',
        name: [i.product_name, variant(i.variant_options)].filter(Boolean).join(' - ').slice(0, 500),
        unit: 'cái',
        quantity: i.qty,
        gross: Math.round(Number(i.line_total_with_discount_incl_tax)),
        vatRate: rate(i.tax_percent)
      })),
      ...(Number(o.shipping_fee_incl_tax) > 0
        ? [
            {
              key: '',
              name: 'Phí giao hàng',
              unit: 'lần',
              quantity: 1,
              gross: Math.round(Number(o.shipping_fee_incl_tax)),
              vatRate: rate(
                Number(o.shipping_tax_amount) > 0
                  ? Math.round((100 * Number(o.shipping_tax_amount)) / Number(o.shipping_fee_excl_tax))
                  : 0
              )
            }
          ]
        : [])
    ]
  };
}

/** The draft as it will be sent. A person may change the buyer, names, units and (for orders) VAT rates; never amounts or quantities. */
async function build(row) {
  const s = await source(row);
  const buyer = {
    companyName: '',
    taxCode: '',
    buyerName: '',
    address: s.address ?? '',
    email: s.email && s.email.length <= 50 ? s.email : '',
    ...s.buyer,
    ...row.data?.buyer
  };
  const lines = s.lines.map((l, i) => {
    const edit = row.data?.lines?.[i] ?? {};
    const line = {
      ...l,
      name: edit.name ?? l.name,
      unit: edit.unit ?? l.unit,
      vatRate: s.fixedVat ? l.vatRate : (edit.vatRate ?? l.vatRate)
    };
    return { ...line, ...amounts(line) };
  });
  const total = k => lines.reduce((sum, l) => sum + l[k], 0);
  return { source: s, buyer, lines, net: total('net'), vat: total('vat'), total: total('total') };
}
export function toXinvoice(draft) {
  const { buyer, source: s } = draft;
  if (draft.lines.some(l => !l.vatRate)) fail(400, 'VAT_REQUIRED', 'Choose a VAT rate for every line');
  if (buyer.taxCode && !buyer.companyName) fail(400, 'COMPANY_REQUIRED', 'A tax code needs a company name');
  if (!buyer.companyName && !buyer.buyerName) fail(400, 'BUYER_REQUIRED', 'Enter a buyer or company name');
  return {
    seriesNotation: credential('xinvoiceSeries'),
    buyerInfo: Object.fromEntries(Object.entries(buyer).filter(([, v]) => v)),
    paymentInfo: { referenceCode: s.reference },
    items: draft.lines.map(l => ({
      goodsNature: 'Hàng hóa',
      itemName: l.name,
      unitOfMeasure: l.unit,
      quantity: String(l.quantity),
      unitPrice: String(Number((l.net / l.quantity).toFixed(6))),
      taxRate: l.vatRate
    })),
    metadata: { orderId: s.uuid, currency: 'VND', paymentMethod: 'TM/CK' }
  };
}

const find = async id =>
  (await one(pool, 'SELECT * FROM saas_einvoice WHERE einvoice_id = $1', [Number(id) || 0])) ?? fail(404, 'NOT_FOUND');
/** Admin: everything on the review screen. */
export async function getEinvoice(id) {
  const row = await find(id);
  const d = await build(row);
  return {
    id: row.einvoice_id,
    status: row.status,
    kind: d.source.kind,
    orderNumber: d.source.orderNumber,
    orderUuid: d.source.kind === 'order' ? d.source.uuid : undefined,
    editable: REVIEWABLE.includes(row.status),
    onXinvoice: Boolean(row.provider_id),
    paidOk: d.source.paidOk,
    fixedVat: d.source.fixedVat,
    paid: d.source.paid,
    buyer: d.buyer,
    lines: d.lines.map(({ name, unit, quantity, vatRate, net, vat, total }) => ({
      name,
      unit,
      quantity,
      vatRate,
      net,
      vat,
      total
    })),
    net: d.net,
    vat: d.vat,
    total: d.total,
    seriesNotation: credential('xinvoiceSeries'),
    invoiceNumber: row.invoice_number,
    taxAuthorityCode: row.tax_authority_code,
    lastError: row.last_error,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at
  };
}
function edits(body, row) {
  const b = body.buyer ?? {};
  const optional = (k, max) => text(b[k], k, max, { required: false }) ?? '';
  const taxCode = optional('taxCode', 14);
  if (taxCode && !/^\d{10}(-?\d{3})?$|^\d{12}$/.test(taxCode))
    fail(400, 'BAD_TAX_CODE', 'The tax code must have 10, 12 or 13 digits');
  if (!Array.isArray(body.lines)) fail(400, 'INVALID_INPUT', 'lines is required');
  return {
    ...row.data,
    buyer: {
      companyName: optional('companyName', 400),
      taxCode,
      buyerName: optional('buyerName', 100),
      address: optional('address', 400),
      email: b.email ? email(text(b.email, 'email', 50)) : ''
    },
    lines: body.lines.map(l => ({
      name: text(l.name, 'name', 500),
      unit: text(l.unit, 'unit', 50),
      vatRate:
        !l.vatRate || VAT.includes(l.vatRate) || /^KHAC:\d{1,2}(\.\d{1,2})?%$/.test(l.vatRate)
          ? (l.vatRate ?? '')
          : fail(400, 'INVALID_INPUT', 'vatRate is not supported')
    }))
  };
}
const locked = () => fail(409, 'EINVOICE_LOCKED');
/** Once a draft exists on Xinvoice its content can no longer change here. */
const EDITABLE = `status = ANY($2) AND provider_id IS NULL`;
export async function saveEinvoice(id, body) {
  const row = await find(id);
  const r = await pool.query(
    `UPDATE saas_einvoice SET data = $3, status = CASE WHEN status = 'skipped' THEN 'draft' ELSE status END, updated_at = now() WHERE einvoice_id = $1 AND ${EDITABLE}`,
    [row.einvoice_id, REVIEWABLE, edits(body, row)]
  );
  if (!r.rowCount) locked();
  return getEinvoice(id);
}
/** Admin: the one step that makes a real invoice. Two people clicking at once send it once. */
export async function issueEinvoice(id, body, user) {
  if (!ready()) fail(400, 'XINVOICE_NOT_CONFIGURED', 'Enter the App ID, App Secret and invoice series first');
  const row = await find(id);
  if (row.status === 'needs_review' && body.notOnXinvoice !== true) fail(409, 'CHECK_XINVOICE');
  let changed;
  if (row.provider_id) {
    // a draft that an earlier version already put on Xinvoice
    changed = await pool.query(
      `UPDATE saas_einvoice SET status = 'issuing', approved_by = $2, approved_at = now(), next_attempt_at = now(), updated_at = now() WHERE einvoice_id = $1 AND status IN ('draft','error')`,
      [row.einvoice_id, user]
    );
  } else {
    const next = { ...row, data: edits(body, row) };
    const draft = await build(next);
    if (!draft.source.paidOk) fail(409, 'ORDER_NOT_PAID');
    toXinvoice(draft); // stops here when something is missing
    // Keep exactly what was approved, so a later change of the customer's profile cannot alter it.
    const data = { buyer: draft.buyer, lines: draft.lines.map(({ name, unit, vatRate }) => ({ name, unit, vatRate })) };
    changed = await pool.query(
      `UPDATE saas_einvoice SET data = $3, status = 'pending', attempts = 0, last_error = NULL, approved_by = $4, approved_at = now(), next_attempt_at = now(), updated_at = now()
      WHERE einvoice_id = $1 AND ${EDITABLE}`,
      [row.einvoice_id, REVIEWABLE, data, user]
    );
  }
  if (!changed.rowCount) locked();
  await processEinvoices();
  return getEinvoice(id);
}
export async function skipEinvoice(id) {
  const r = await pool.query(
    `UPDATE saas_einvoice SET status = 'skipped', updated_at = now() WHERE einvoice_id = $1 AND status IN ('draft','error') AND provider_id IS NULL`,
    [Number(id) || 0]
  );
  if (!r.rowCount) locked();
}

/** ---------- Sending ---------- */
const set = (id, values) => {
  const k = Object.keys(values);
  return pool.query(
    `UPDATE saas_einvoice SET ${k.map((n, i) => `${n} = $${i + 2}`).join(', ')}, updated_at = now() WHERE einvoice_id = $1`,
    [id, ...Object.values(values)]
  );
};
const later = attempts => new Date(Date.now() + Math.min(3600e3, 30e3 * 2 ** attempts));

const ready = () => ['xinvoiceAppId', 'xinvoiceAppSecret', 'xinvoiceSeries'].every(k => credential(k));
/** Admin: check the keys without creating anything. */
export async function testXinvoice() {
  if (!ready()) fail(400, 'XINVOICE_NOT_CONFIGURED', 'Enter the App ID, App Secret and invoice series first');
  try {
    await call('GET', '/identity');
  } catch (e) {
    fail(502, 'XINVOICE_FAILED', e.message);
  }
  return { ok: true, server: base() };
}

/** Cron, and right after "Issue". Each row is claimed before Xinvoice is called, so two workers never send the same invoice. */
export async function processEinvoices() {
  if (!ready()) return;
  // A worker that died mid-call may or may not have created the invoice. Only a person can tell.
  await pool.query(
    `UPDATE saas_einvoice SET status = 'needs_review', last_error = 'Worker stopped while sending' WHERE status = 'sending' AND updated_at < now() - interval '10 minutes'`
  );
  for (let i = 0; i < 50; i++) {
    const row = await one(
      pool,
      `UPDATE saas_einvoice SET status = 'sending', attempts = attempts + 1, updated_at = now() WHERE einvoice_id = (
      SELECT einvoice_id FROM saas_einvoice WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY einvoice_id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`
    );
    if (!row) break;
    let body;
    try {
      const draft = await build(row);
      if (!draft.source.paidOk) fail(409, 'ORDER_NOT_PAID', 'The order is no longer paid');
      body = toXinvoice(draft);
    } catch (e) {
      await set(row.einvoice_id, { status: 'error', last_error: String(e.message).slice(0, 500) });
      continue;
    }
    try {
      const draft = await call('POST', '/invoices/draft', body);
      await set(row.einvoice_id, {
        status: 'issuing',
        provider_id: draft.id,
        last_error: null,
        next_attempt_at: new Date()
      });
    } catch (e) {
      const status = !e.rejected ? 'needs_review' : e.retry ? 'pending' : 'error';
      await set(row.einvoice_id, {
        status,
        last_error: String(e.message).slice(0, 500),
        next_attempt_at: later(row.attempts)
      });
    }
  }
  // From here on we know the Xinvoice id, so asking for its status first makes every retry safe.
  for (const row of await rows(
    pool,
    `UPDATE saas_einvoice SET next_attempt_at = now() + interval '30 seconds' WHERE einvoice_id IN (
      SELECT einvoice_id FROM saas_einvoice WHERE status IN ('draft','issuing','processing') AND provider_id IS NOT NULL AND next_attempt_at <= now() ORDER BY next_attempt_at LIMIT 50 FOR UPDATE SKIP LOCKED) RETURNING *`
  )) {
    try {
      let remote = await call('GET', `/invoices/${row.provider_id}`);
      if (remote.status === 'draft' && row.status === 'issuing')
        remote = await call('POST', `/invoices/${row.provider_id}/issue`);
      if (remote.status === 'draft') await set(row.einvoice_id, { next_attempt_at: new Date(Date.now() + 3600e3) });
      else
        await set(row.einvoice_id, {
          status: remote.status,
          invoice_number: remote.invoiceNumber ?? null,
          tax_authority_code: remote.taxAuthorityCode ?? null,
          last_error: null
        });
    } catch (e) {
      await set(row.einvoice_id, { last_error: String(e.message).slice(0, 500), next_attempt_at: later(6) });
    }
  }
}

export const listEinvoices = () =>
  rows(
    pool,
    `SELECT e.einvoice_id AS id, CASE WHEN e.order_id IS NULL THEN 'subscription' ELSE 'order' END AS kind, d.order_number AS "orderNumber",
  COALESCE(NULLIF(e.data->'buyer'->>'companyName', ''), NULLIF(e.data->'buyer'->>'buyerName', ''), o.legal_name, o.name, d.customer_full_name, (SELECT a.recipient FROM order_address a WHERE a.order_address_id = COALESCE(d.billing_address_id, d.shipping_address_id)), d.customer_email) AS buyer,
  COALESCE(i.total, d.grand_total)::float8 AS total, e.status, e.created_at AS "createdAt", e.invoice_number AS "invoiceNumber", e.tax_authority_code AS "taxAuthorityCode", e.last_error AS "lastError"
  FROM saas_einvoice e LEFT JOIN saas_invoice i USING (invoice_id) LEFT JOIN saas_organization o USING (organization_id) LEFT JOIN "order" d ON d.order_id = e.order_id
  ORDER BY e.status IN ('draft','error','needs_review') DESC, e.einvoice_id DESC LIMIT 200`
  );
