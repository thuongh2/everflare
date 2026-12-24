// Local stand-in for Casso Xinvoice. No sign-up, no dependencies, nothing leaves your machine.
// Run: node xinvoice-mock.mjs   (Node 18+, port 4010, or set PORT)
// Rules follow the public spec: https://xinvoice.vn/docs/openapi/xinvoice-openapi.yaml
// The shape of `data` is partly inferred from Casso's examples; check it against the real API before go-live.
// Force a result with metadata.mock: "invalid" | "failed" | "quota" | "down"
import http from 'node:http';
import { randomUUID, randomBytes } from 'node:crypto';

const PORT = Number(process.env.PORT || 4010);
const DELAY = Number(process.env.MOCK_DELAY_MS || 1500); // time spent in "processing"
const tokens = new Map();
const invoices = new Map();
let nextNumber = 1;

const DECIMAL = /^\d{1,15}(\.\d{1,6})?$/;
const TAX = /^(0%|5%|8%|10%|KCT|KKKNT|KHAC:\d{1,2}(\.\d{1,2})?%)$/;
const NATURES = ['Hàng hóa', 'Khuyến mại', 'Ghi chú/diễn giải'];
const TOP = ['seriesNotation', 'issuedAt', 'sellerInfo', 'buyerInfo', 'paymentInfo', 'summary', 'metadata', 'items'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

class ApiError extends Error {
  constructor(status, code, fields) {
    super(code);
    Object.assign(this, { status, code, fields });
  }
}

function validate(b) {
  const f = [];
  const bad = (path, message) => f.push({ path, message });
  if (!b || typeof b !== 'object' || Array.isArray(b))
    throw new ApiError(400, 'VALIDATION_ERROR', [{ path: '', message: 'body must be a JSON object' }]);
  for (const k of Object.keys(b)) if (!TOP.includes(k)) bad(k, 'unknown field');
  if (!/^\d[CK]\d{2}[TM][A-Za-z0-9]{2}$/.test(b.seriesNotation ?? ''))
    bad('seriesNotation', 'expected a value like 1C26TAA');
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 500) bad('items', '1 to 500 items required');
  else
    b.items.forEach((it, i) => {
      const p = `items.${i}.`;
      const nature = it.goodsNature ?? 'Hàng hóa';
      if (!NATURES.includes(nature)) bad(p + 'goodsNature', 'not supported');
      if (!it.itemName || it.itemName.length > 500) bad(p + 'itemName', 'required, up to 500 characters');
      for (const k of ['amount', 'taxAmount']) if (k in it) bad(p + k, 'computed by the system, do not send');
      if (nature === 'Ghi chú/diễn giải') return;
      if (!it.unitOfMeasure) bad(p + 'unitOfMeasure', 'required');
      for (const k of ['quantity', 'unitPrice'])
        if (typeof it[k] !== 'string' || !DECIMAL.test(it[k])) bad(p + k, 'must be a decimal string, for example "2"');
      if (it.taxRate !== undefined && !TAX.test(it.taxRate)) bad(p + 'taxRate', 'not a supported rate');
    });
  if (f.length) throw new ApiError(400, 'VALIDATION_ERROR', f);
  if (b.items.some(i => i.goodsNature !== 'Ghi chú/diễn giải' && i.taxRate === undefined))
    throw new ApiError(422, 'TAX_RATE_REQUIRED');
  if (b.buyerInfo?.taxCode && !b.buyerInfo.companyName)
    throw new ApiError(400, 'BUYER_COMPANY_NAME_REQUIRED_WITH_TAX_CODE');
}

function create(body, issue) {
  if (body?.metadata?.mock === 'down') throw new ApiError(503, 'TAX_AUTHORITY_UNAVAILABLE');
  validate(body);
  let net = 0,
    tax = 0;
  for (const it of body.items) {
    const amount = Number(it.quantity || 0) * Number(it.unitPrice || 0);
    net += amount;
    tax += (amount * (parseFloat(String(it.taxRate || '0').replace('KHAC:', '')) || 0)) / 100;
  }
  const inv = {
    id: randomUUID(),
    status: 'draft',
    seriesNotation: body.seriesNotation,
    lookupCode: randomBytes(5).toString('hex').toUpperCase(),
    invoiceNumber: null,
    taxAuthorityCode: null,
    buyerInfo: body.buyerInfo ?? {},
    items: body.items,
    metadata: body.metadata ?? {},
    mockTotals: { net: Math.round(net), tax: Math.round(tax), total: Math.round(net + tax) }
  };
  if (issue) send(inv);
  invoices.set(inv.id, inv);
  return inv;
}

function send(inv) {
  if (inv.metadata.mock === 'quota') throw new ApiError(402, 'INVOICE_QUOTA_EXCEEDED');
  inv.status = 'processing';
  setTimeout(() => {
    const m = inv.metadata.mock;
    inv.status = m === 'invalid' || m === 'failed' ? m : 'valid';
    if (inv.status === 'valid') {
      inv.invoiceNumber = String(nextNumber++);
      inv.taxAuthorityCode = 'MOCK-' + inv.invoiceNumber.padStart(11, '0');
    }
    console.log(`invoice ${inv.id} -> ${inv.status}`);
  }, DELAY);
}

function find(id) {
  const inv = UUID.test(id) && invoices.get(id);
  if (!inv) throw new ApiError(404, 'INVOICE_NOT_FOUND');
  return inv;
}

async function read(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > 1e6) throw new ApiError(413, 'PAYLOAD_TOO_LARGE');
  }
  return s;
}
const json = s => {
  try {
    return JSON.parse(s);
  } catch {
    throw new ApiError(400, 'VALIDATION_ERROR', [{ path: '', message: 'invalid JSON' }]);
  }
};

http
  .createServer(async (req, res) => {
    const requestId = randomUUID();
    const reply = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    const ok = (status, data) => reply(status, { code: 'SUCCEED', message: 'OK (mock)', requestId, data });
    try {
      const path = new URL(req.url, 'http://x').pathname;
      const raw = await read(req);
      if (req.method === 'POST' && path === '/oauth/token') {
        const p = new URLSearchParams(raw);
        if (!p.get('app_id') || !p.get('app_secret')) throw new ApiError(401, 'UNAUTHORIZED');
        const access_token = randomBytes(24).toString('hex');
        tokens.set(access_token, Date.now() + 900e3);
        return reply(200, { access_token, token_type: 'Bearer', expires_in: 900 });
      }
      if (!(tokens.get((req.headers.authorization || '').replace(/^Bearer /, '')) > Date.now()))
        throw new ApiError(401, 'UNAUTHORIZED');
      if (req.method === 'GET' && path === '/xinvoice/v1/identity') return ok(200, { mock: true });
      const base = '/xinvoice/v1/invoices';
      if (req.method === 'POST' && path === `${base}/issue`) return ok(201, create(json(raw), true));
      if (req.method === 'POST' && path === `${base}/draft`) return ok(201, create(json(raw), false));
      let m;
      if (req.method === 'POST' && (m = path.match(/\/invoices\/([^/]+)\/issue$/))) {
        const inv = find(m[1]);
        if (inv.status !== 'draft') throw new ApiError(409, 'INVOICE_NOT_DRAFT');
        send(inv);
        return ok(200, inv);
      }
      if (req.method === 'GET' && (m = path.match(/\/invoices\/([^/]+)$/))) return ok(200, find(m[1]));
      throw new ApiError(404, 'ROUTE_NOT_FOUND');
    } catch (e) {
      if (!(e instanceof ApiError)) console.error(e);
      const code = e.code && e.status ? e.code : 'INTERNAL_ERROR';
      reply(e.status || 500, {
        code,
        message: code + ' (mock)',
        ...(e.status === 401 ? {} : { requestId }),
        ...(e.fields ? { fields: e.fields } : {})
      });
    }
  })
  .listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Xinvoice mock: http://localhost:${PORT}`));
