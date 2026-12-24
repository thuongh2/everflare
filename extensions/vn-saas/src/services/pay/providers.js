import { ZaloPay } from '@longdoo/node-payment-gateway/zalopay';
import { PayOS } from '@payos/node';
import { MomoApiError, MomoClient, MOMO_PRODUCTION_URL, MOMO_SANDBOX_URL } from 'momo-payment';
import { VNPay } from 'vnpay';
import { fail, HttpError, settings } from '../../lib/core.js';
import { credential } from '../config.js';
import { demoGateway, demoOn } from '../demo.js';

/**
 * Each gateway through its library, behind one shape:
 *   create(link, {back, notify, title, ip}) -> { url, id }
 *   query(link)        -> { state: 'paid' | 'open' | 'failed', final, payments: [{ reference, amount, at }], message }
 *   read(request)      -> the same plus { ref }; throws BAD_SIGNATURE. Only what the gateway signed is used.
 *   refund(refund)     -> { state: 'done' | 'sending' | 'failed', id, message }
 * `final: false` on a failure means the customer can still pay with this link until it expires.
 */
const VN = (at, sep = '') =>
  new Date(at).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).replace(/[-: ]/g, sep);
/** 14 digits in Vietnamese time, whatever time zone the server runs in. */
export const vnStamp = at => Number(VN(at));
const fromStamp = s => {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(String(s ?? ''));
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}+07:00`) : null;
};
const when = v => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(+d) ? d : null;
};
const plain = s =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 ]/g, ' ');
const live = name => settings()[`${name}Live`] === true;
const keys = names => names.map(k => credential(k) || fail(503, 'PAY_NOT_CONFIGURED'));
const badSignature = () => fail(400, 'BAD_SIGNATURE');
/** Two of the libraries never give up waiting on their own. */
const inTime = (name, work) => {
  let timer;
  return Promise.race([
    work,
    new Promise((_, no) => {
      timer = setTimeout(() => no(new HttpError(502, 'PAY_UNAVAILABLE', `${name} did not answer`)), 30e3);
    })
  ])
    .catch(e => {
      throw e instanceof HttpError ? e : new HttpError(502, 'PAY_UNAVAILABLE', `${name}: ${e.message}`);
    })
    .finally(() => clearTimeout(timer));
};
const refused = (name, message) => fail(502, 'PAY_REJECTED', `${name}: ${message}`);

/** ---------- payOS: VietQR bank transfer. Official SDK. There is no refund API. ---------- */
const payosClient = () => {
  const [clientId, apiKey, checksumKey] = keys(['payosClientId', 'payosApiKey', 'payosChecksumKey']);
  return new PayOS({
    clientId,
    apiKey,
    checksumKey,
    baseURL: process.env.PAYOS_URL || undefined,
    timeout: 20e3,
    maxRetries: 0,
    logLevel: 'off'
  });
};
const payosTime = s => when(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s ?? '') ? `${s.replace(' ', 'T')}+07:00` : s);
const payos = {
  code: 'payos',
  name: 'payOS',
  keys: ['payosClientId', 'payosApiKey', 'payosChecksumKey'],
  min: 1,
  refunds: false,
  async create(link, { back }) {
    const d = await inTime(
      'payOS',
      payosClient().paymentRequests.create({
        orderCode: Number(link.ref),
        amount: Number(link.amount),
        returnUrl: back,
        cancelUrl: back,
        expiredAt: Math.floor(link.expires_at / 1000),
        // Banks that are not linked through payOS keep only 9 characters of the description.
        description: `S${Number(link.ref).toString(36).toUpperCase()}`.slice(0, 9)
      })
    );
    return { url: d.checkoutUrl, id: d.paymentLinkId, qr: d.qrCode };
  },
  async query(link) {
    let d;
    try {
      d = await payosClient().paymentRequests.get(Number(link.ref));
    } catch (e) {
      if (e.status === 404 || (e.code && e.status === 200))
        return { state: 'failed', final: link.expires_at < new Date(), payments: [], message: e.desc };
      return inTime('payOS', Promise.reject(e));
    }
    const payments = (d.transactions ?? []).map(t => ({
      reference: `${d.id}:${t.reference}`,
      amount: Number(t.amount),
      at: payosTime(t.transactionDateTime)
    }));
    return {
      state: d.status === 'PAID' ? 'paid' : ['CANCELLED', 'EXPIRED', 'FAILED'].includes(d.status) ? 'failed' : 'open',
      final: true,
      payments,
      message: d.status === 'CANCELLED' ? 'Khách đã hủy' : d.status === 'EXPIRED' ? 'Hết hạn thanh toán' : null
    };
  },
  async cancel(link) {
    await inTime('payOS', payosClient().paymentRequests.cancel(Number(link.ref), 'Doi cach thanh toan'));
  },
  async read({ body }) {
    let d;
    const client = payosClient();
    try {
      d = await client.webhooks.verify(body);
    } catch {
      badSignature();
    }
    if (d.code !== '00') return { ref: String(d.orderCode), state: 'open', payments: [] };
    return {
      ref: String(d.orderCode),
      state: 'paid',
      payments: [
        {
          reference: `${d.paymentLinkId}:${d.reference}`,
          amount: Number(d.amount),
          at: payosTime(d.transactionDateTime)
        }
      ]
    };
  },
  async test() {
    try {
      await payosClient().paymentRequests.get(1);
    } catch (e) {
      if (e.status !== 404 && !(e.code && e.status === 200)) refused('payOS', e.desc || e.message);
    }
  },
  confirmWebhook: url => inTime('payOS', payosClient().webhooks.confirm(url))
};

/** ---------- MoMo ---------- */
const momoClient = () => {
  const [partnerCode, accessKey, secretKey] = keys(['momoPartnerCode', 'momoAccessKey', 'momoSecretKey']);
  return new MomoClient({
    partnerCode,
    accessKey,
    secretKey,
    endpoint: process.env.MOMO_URL || (live('momo') ? MOMO_PRODUCTION_URL : MOMO_SANDBOX_URL)
  });
};
const MOMO_WAITING = [1000, 7000, 7002, 9000];
/** Codes MoMo calls final. Any other code is about our request, not about the money. */
const MOMO_FAILED = [
  98, 99, 1001, 1002, 1003, 1004, 1005, 1006, 1007, 1017, 1026, 1080, 1081, 1088, 2019, 4001, 4002, 4100
];
/** The library throws for every code except 0, also for "still being processed". */
const momoCall = async work => {
  try {
    return await work;
  } catch (e) {
    if (e instanceof MomoApiError && Number.isInteger(e.response?.resultCode)) return e.response;
    return inTime('MoMo', Promise.reject(e));
  }
};
const momoResult = d => {
  const code = Number(d.resultCode);
  return {
    state: code === 0 ? 'paid' : MOMO_FAILED.includes(code) ? 'failed' : 'open',
    final: true,
    message: code === 0 ? null : d.message,
    payments:
      code === 0 ? [{ reference: String(d.transId), amount: Number(d.amount), at: when(Number(d.responseTime)) }] : []
  };
};
const momo = {
  code: 'momo',
  name: 'MoMo',
  keys: ['momoPartnerCode', 'momoAccessKey', 'momoSecretKey'],
  min: 1000,
  max: 50e6,
  refunds: true,
  slow: true,
  async create(link, { back, notify, title }) {
    const d = await momoCall(
      momoClient().createPayment({
        orderId: link.ref,
        requestId: link.ref,
        amount: Number(link.amount),
        orderInfo: title,
        redirectUrl: back,
        ipnUrl: notify,
        requestType: 'captureWallet',
        autoCapture: true,
        lang: 'vi'
      })
    );
    return Number(d.resultCode) === 0 && d.payUrl
      ? { url: d.payUrl, id: d.requestId }
      : refused('MoMo', `${d.message} (${d.resultCode})`);
  },
  async query(link) {
    const d = await momoCall(momoClient().queryTransaction({ orderId: link.ref, requestId: `Q${Date.now()}` }));
    const code = Number(d.resultCode);
    if (code === 42) return { state: 'failed', final: true, payments: [], message: d.message };
    if (code !== 0 && !MOMO_WAITING.includes(code) && !MOMO_FAILED.includes(code))
      refused('MoMo', `${d.message} (${code})`);
    return momoResult(d);
  },
  read({ body }) {
    if (!momoClient().verifySignature(body ?? {}) || body.partnerCode !== credential('momoPartnerCode')) badSignature();
    return { ref: String(body.orderId), ...momoResult(body) };
  },
  async refund({ ref, amount, reference, note }) {
    return momoRefund(
      await momoCall(
        momoClient().refundPayment({
          orderId: ref,
          requestId: ref,
          amount: Number(amount),
          transId: Number(reference),
          description: note
        })
      )
    );
  },
  async refundState({ ref, created_at: at }) {
    const d = await momoCall(momoClient().queryRefund({ orderId: ref, requestId: `Q${Date.now()}` }));
    // MoMo never got the request, for example because the connection broke.
    if (Number(d.resultCode) === 42)
      return { state: Date.now() - at > 600e3 ? 'failed' : 'sending', message: d.message };
    // Any other code is about this question, not about the money: calling it failed would let staff refund twice.
    if (Number(d.resultCode) !== 0 && !MOMO_FAILED.includes(Number(d.resultCode)))
      return { ...momoRefund(d), state: 'sending' };
    return momoRefund(d);
  },
  async test() {
    const d = await momoCall(
      momoClient().queryTransaction({ orderId: `TEST${Date.now()}`, requestId: `Q${Date.now()}` })
    );
    if (Number(d.resultCode) !== 42) refused('MoMo', `${d.message} (${d.resultCode})`);
  }
};
const momoRefund = d => {
  const code = Number(d.resultCode);
  return {
    state: code === 0 ? 'done' : [...MOMO_WAITING, 10, 40, 41, 43, 99].includes(code) ? 'sending' : 'failed',
    id: d.transId ? String(d.transId) : null,
    message: code === 0 ? null : `${d.message} (${code})`
  };
};

/** ---------- ZaloPay ---------- */
const zaloClient = () => {
  const [appId, key1, key2] = keys(['zalopayAppId', 'zalopayKey1', 'zalopayKey2']);
  return new ZaloPay({
    appId,
    key1,
    key2,
    testMode: !live('zalopay'),
    openApiHost: process.env.ZALOPAY_URL || undefined
  });
};
/** Wrong keys or a busy ZaloPay say nothing about the money. */
const ZALO_UNCLEAR = [-401, -402, -429, -500, -999];
const zaloPaid = d => [{ reference: String(d.zp_trans_id), amount: Number(d.amount), at: when(Number(d.server_time)) }];
const zalopay = {
  code: 'zalopay',
  name: 'ZaloPay',
  keys: ['zalopayAppId', 'zalopayKey1', 'zalopayKey2'],
  min: 1000,
  refunds: true,
  /** ZaloPay wants the Vietnamese date in front of our own code. */
  ref: (code, at) => `${String(vnStamp(at)).slice(2, 8)}_${code}`,
  async create(link, { back, notify, title, seconds }) {
    const d = await inTime(
      'ZaloPay',
      zaloClient().createOrder({
        appTransId: link.ref,
        appTime: +link.created_at,
        amount: Number(link.amount),
        description: title,
        redirectUrl: back,
        callbackUrl: notify,
        expireDurationSeconds: seconds
      })
    );
    return d.isSuccess && d.order_url
      ? { url: d.order_url, id: d.zp_trans_token }
      : refused('ZaloPay', `${d.message} (${d.sub_return_code})`);
  },
  async query(link) {
    const d = await inTime('ZaloPay', zaloClient().queryDr({ app_trans_id: link.ref }));
    if (d.isSuccess) return { state: 'paid', final: true, payments: zaloPaid(d) };
    if (d.isProcessing) return { state: 'open', payments: [] };
    if (ZALO_UNCLEAR.includes(Number(d.sub_return_code))) refused('ZaloPay', `${d.message} (${d.sub_return_code})`);
    return { state: 'failed', final: Number(d.sub_return_code) === -54, payments: [], message: d.message };
  },
  read({ body }) {
    const d = zaloClient().verifyIpnCall(body ?? {});
    if (!d.isVerified || Number(d.app_id) !== Number(credential('zalopayAppId'))) badSignature();
    return Number(d.type) === 1 && d.app_trans_id
      ? { ref: String(d.app_trans_id), state: 'paid', payments: zaloPaid(d) }
      : { ref: '', state: 'open', payments: [] };
  },
  refundRef: (code, at) => `${String(vnStamp(at)).slice(2, 8)}_${credential('zalopayAppId')}_${code}`,
  async refund({ ref, amount, reference, note }) {
    const d = await inTime(
      'ZaloPay',
      zaloClient().refund({ m_refund_id: ref, zp_trans_id: reference, amount: Number(amount), description: note })
    );
    // The answer only says that the request arrived. The result comes from asking again.
    return {
      state: d.isSuccess || d.isProcessing ? 'sending' : 'failed',
      ask: true,
      id: d.refund_id ? String(d.refund_id) : null,
      message: d.isSuccess ? null : d.message
    };
  },
  async refundState({ ref, created_at: at }) {
    const d = await inTime('ZaloPay', zaloClient().queryRefund({ m_refund_id: ref }));
    if (d.isSuccess) return { state: 'done' };
    const waiting =
      d.isProcessing ||
      [-1, -16].includes(Number(d.sub_return_code)) ||
      (Number(d.sub_return_code) === -101 && Date.now() - at < 600e3) ||
      ZALO_UNCLEAR.includes(Number(d.sub_return_code));
    return { state: waiting ? 'sending' : 'failed', message: `${d.message} (${d.sub_return_code})` };
  },
  async test() {
    const d = await inTime(
      'ZaloPay',
      zaloClient().queryDr({ app_trans_id: `${String(vnStamp(new Date())).slice(2, 8)}_TEST${Date.now()}` })
    );
    if (d.isSuccess || Number(d.sub_return_code) === -101) return;
    refused('ZaloPay', `${d.message} (${d.sub_return_code})`);
  }
};

/** ---------- VNPay ---------- */
const split = url => {
  const u = new URL(url);
  return [u.origin, u.pathname.slice(1)];
};
/** The live addresses come from VNPay with the contract, so they are settings and never guessed. */
const vnpayUrls = () =>
  process.env.VNPAY_PAY_URL
    ? [process.env.VNPAY_PAY_URL, process.env.VNPAY_API_URL]
    : live('vnpay')
      ? keys(['vnpayPayUrl', 'vnpayApiUrl'])
      : [
          'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html',
          'https://sandbox.vnpayment.vn/merchant_webapi/api/transaction'
        ];
const vnpayClient = () => {
  const [tmnCode, secureSecret] = keys(['vnpayTmnCode', 'vnpaySecret']);
  const [[vnpayHost, paymentEndpoint], [queryDrAndRefundHost, queryDrRefundEndpoint]] = vnpayUrls().map(split);
  return new VNPay({
    tmnCode,
    secureSecret,
    vnpayHost,
    queryDrAndRefundHost,
    endpoints: { paymentEndpoint, queryDrRefundEndpoint }
  });
};
const address = ip => {
  const v = String(ip ?? '').replace(/^::ffff:/, '');
  return v.length >= 7 && v.length <= 45 ? v : '127.0.0.1';
};
const requestId = () => `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const vnpayAsk = (ref, at) =>
  inTime(
    'VNPay',
    vnpayClient().queryDr({
      vnp_RequestId: requestId(),
      vnp_TxnRef: ref,
      vnp_TransactionDate: vnStamp(at),
      vnp_CreateDate: vnStamp(new Date()),
      vnp_IpAddr: '127.0.0.1',
      vnp_OrderInfo: `Truy van ${ref}`
    })
  );
const vnpay = {
  code: 'vnpay',
  name: 'VNPay',
  keys: ['vnpayTmnCode', 'vnpaySecret'],
  min: 5000,
  refunds: true,
  exactMinutes: 15,
  ready: () => !live('vnpay') || !!process.env.VNPAY_PAY_URL || ['vnpayPayUrl', 'vnpayApiUrl'].every(credential),
  create: (link, { back, title, ip }) => ({
    id: null,
    url: vnpayClient().buildPaymentUrl({
      vnp_TxnRef: link.ref,
      vnp_Amount: Number(link.amount),
      vnp_OrderInfo: plain(title),
      vnp_IpAddr: address(ip),
      vnp_ReturnUrl: back,
      vnp_CreateDate: vnStamp(link.created_at),
      vnp_ExpireDate: vnStamp(link.expires_at)
    })
  }),
  async query(link) {
    const d = await vnpayAsk(link.ref, link.created_at);
    if (!d.isVerified) refused('VNPay', `${d.message} (${d.vnp_ResponseCode})`);
    // 91: the customer has not opened or finished the VNPay page.
    if (String(d.vnp_ResponseCode) === '91')
      return { state: link.expires_at < new Date() ? 'failed' : 'open', final: true, payments: [], message: d.message };
    if (String(d.vnp_ResponseCode) !== '00') refused('VNPay', `${d.message} (${d.vnp_ResponseCode})`);
    const status = String(d.vnp_TransactionStatus);
    // After a refund VNPay describes the refund here (types 02 and 03), which means the payment itself went through.
    const paid = status === '00' && !['02', '03'].includes(String(d.vnp_TransactionType));
    return {
      state: paid ? 'paid' : status === '02' ? 'failed' : 'open',
      final: true,
      message: status === '02' ? 'Giao dịch không thành công' : null,
      payments: paid
        ? [{ reference: String(d.vnp_TransactionNo), amount: Number(d.vnp_Amount) / 100, at: fromStamp(d.vnp_PayDate) }]
        : []
    };
  },
  read({ query }) {
    // Only VNPay's own fields are signed.
    const own = Object.fromEntries(
      Object.entries(query ?? {}).filter(([k, v]) => k.startsWith('vnp_') && typeof v === 'string')
    );
    let d;
    try {
      d = vnpayClient().verifyIpnCall(own);
    } catch (e) {
      if (e instanceof HttpError) throw e;
      badSignature();
    }
    if (!d.isVerified || d.vnp_TmnCode !== credential('vnpayTmnCode')) badSignature();
    const paid = d.isSuccess && d.vnp_TransactionStatus === '00';
    return {
      ref: String(d.vnp_TxnRef),
      amount: d.vnp_Amount,
      state: paid ? 'paid' : 'failed',
      final: true,
      message: paid ? null : d.message,
      payments: paid
        ? [{ reference: String(d.vnp_TransactionNo), amount: d.vnp_Amount, at: fromStamp(d.vnp_PayDate) }]
        : []
    };
  },
  async refund({ ref, amount, reference, note, by, link, full }) {
    const d = await inTime(
      'VNPay',
      vnpayClient().refund({
        vnp_RequestId: ref,
        vnp_TransactionType: full ? '02' : '03',
        vnp_TxnRef: link.ref,
        vnp_Amount: Number(amount),
        vnp_TransactionNo: Number(reference),
        vnp_TransactionDate: vnStamp(link.created_at),
        vnp_CreateBy: by || 'admin',
        vnp_CreateDate: vnStamp(new Date()),
        vnp_IpAddr: '127.0.0.1',
        vnp_OrderInfo: plain(note)
      })
    );
    const code = String(d.vnp_ResponseCode);
    // 00: VNPay took the refund and passes it to the bank. 94: it already has one in progress.
    return {
      state: code === '00' ? 'done' : ['94', '99'].includes(code) ? 'sending' : 'failed',
      id: d.vnp_TransactionNo ? String(d.vnp_TransactionNo) : null,
      message: code === '00' ? null : `${d.message} (${code})`
    };
  },
  async refundState({ link, first }) {
    // VNPay only describes the latest refund, so after an earlier one a person has to look.
    if (!first) return { state: 'sending' };
    const d = await vnpayAsk(link.ref, link.created_at);
    if (!d.isVerified || String(d.vnp_ResponseCode) !== '00' || !['02', '03'].includes(String(d.vnp_TransactionType)))
      return { state: 'sending' };
    return {
      state: ['00', '05', '06'].includes(String(d.vnp_TransactionStatus))
        ? 'done'
        : d.vnp_TransactionStatus === '09'
          ? 'failed'
          : 'sending',
      message: d.vnp_TransactionStatus === '09' ? 'VNPay từ chối hoàn tiền' : null
    };
  },
  async test() {
    const d = await vnpayAsk(`TEST${Date.now()}`, new Date());
    if (!d.isVerified || String(d.vnp_ResponseCode) !== '91') refused('VNPay', `${d.message} (${d.vnp_ResponseCode})`);
  }
};

export const PROVIDERS = { payos, vnpay, momo, zalopay, ...(demoOn ? { demo: demoGateway } : {}) };
export const provider = code => (Object.hasOwn(PROVIDERS, code) ? PROVIDERS[code] : fail(404, 'NOT_FOUND'));
export const isReady = p => p.keys.every(k => credential(k)) && (p.ready?.() ?? true);
/** What money can be recorded under by hand. */
export const METHODS = {
  bank_transfer: 'Chuyển khoản ngân hàng',
  cod: 'Tiền mặt',
  payos: 'payOS',
  vnpay: 'VNPay',
  momo: 'MoMo',
  zalopay: 'ZaloPay',
  ...(demoOn ? { demo: 'Cổng thử' } : {})
};
export const LABELS = {
  payos: 'Quét QR chuyển khoản (payOS)',
  vnpay: 'Thẻ ATM, thẻ quốc tế, QR (VNPay)',
  momo: 'Ví MoMo',
  zalopay: 'Ví ZaloPay',
  bank_transfer: 'Chuyển khoản ngân hàng',
  ...(demoOn ? { demo: 'Thanh toán thử (không mất tiền)' } : {})
};
/** Gateways a customer may use now. `use` is "Orders" or "Plans". */
export const usable = (use, amount) =>
  Object.values(PROVIDERS).filter(
    p =>
      (p.code === 'demo' || settings()[`${p.code}${use}`] === true) &&
      isReady(p) &&
      (amount === undefined || (amount >= p.min && amount <= (p.max ?? Infinity)))
  );
