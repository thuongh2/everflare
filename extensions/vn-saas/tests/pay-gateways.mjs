import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';

/**
 * Stand-ins for payOS, MoMo, ZaloPay and VNPay. Signatures are worked out here from each company's documents,
 * not with the libraries under test, and a request with a wrong one is refused as the real gateway would.
 */
export const KEYS = {
  PAYOS_CLIENT_ID: 'c',
  PAYOS_API_KEY: 'k',
  PAYOS_CHECKSUM_KEY: 'checksum',
  MOMO_PARTNER_CODE: 'MOMOTEST',
  MOMO_ACCESS_KEY: 'acc',
  MOMO_SECRET_KEY: 'momosecret',
  ZALOPAY_APP_ID: '2553',
  ZALOPAY_KEY1: 'zkey1',
  ZALOPAY_KEY2: 'zkey2',
  VNPAY_TMN_CODE: 'TMN12345',
  VNPAY_HASH_SECRET: 'vnpsecret'
};
const mac = (algorithm, key, s) => createHmac(algorithm, key).update(s, 'utf8').digest('hex');
const line = (fields, o) => fields.map(f => `${f}=${o[f] ?? ''}`).join('&');
const stamp = (d = new Date()) => new Date(+d + 7 * 3600e3).toISOString().replace(/\D/g, '').slice(0, 14);
const sorted = o => line(Object.keys(o).sort(), o);

export async function startGateways({ port = 0, host = '127.0.0.1' } = {}) {
  const G = { orders: new Map(), refunds: new Map(), log: [], down: false, refundMode: 'done', refundCalls: 0 };
  let trans = 900100;
  const get = ref => G.orders.get(String(ref));
  const need = (ok, why) => {
    if (!ok) throw new Error(why);
  };
  G.pay = (ref, amount) => {
    const o = get(ref);
    trans += 1;
    o.state = 'paid';
    o.trans = trans;
    o.paid = amount ?? o.amount;
    o.payDate = stamp();
    return o;
  };
  G.refuse = ref => {
    get(ref).state = 'refused';
  };

  /** What the gateway tells the shop: [method, address, body]. */
  G.message = ref => {
    const o = get(ref);
    if (o.kind === 'payos') {
      const data = {
        orderCode: Number(ref),
        amount: o.paid,
        description: o.description,
        accountNumber: '123',
        reference: `FT${o.trans}`,
        transactionDateTime: '2026-12-22 10:00:00',
        currency: 'VND',
        paymentLinkId: o.id,
        code: '00',
        desc: 'Thành công',
        counterAccountBankId: '',
        counterAccountBankName: '',
        counterAccountName: '',
        counterAccountNumber: '',
        virtualAccountName: '',
        virtualAccountNumber: ''
      };
      return [
        'POST',
        null,
        {
          code: '00',
          desc: 'success',
          success: true,
          data,
          signature: mac('sha256', KEYS.PAYOS_CHECKSUM_KEY, sorted(data))
        }
      ];
    }
    if (o.kind === 'momo') {
      const b = {
        partnerCode: KEYS.MOMO_PARTNER_CODE,
        orderId: ref,
        requestId: o.requestId,
        amount: o.amount,
        orderInfo: o.info,
        orderType: 'momo_wallet',
        transId: o.trans ?? 0,
        resultCode: o.state === 'paid' ? 0 : 1006,
        message: o.state === 'paid' ? 'Thành công.' : 'Giao dịch bị từ chối bởi người dùng.',
        payType: 'qr',
        responseTime: Date.now(),
        extraData: ''
      };
      const f = [
        'accessKey',
        'amount',
        'extraData',
        'message',
        'orderId',
        'orderInfo',
        'orderType',
        'partnerCode',
        'payType',
        'requestId',
        'responseTime',
        'resultCode',
        'transId'
      ];
      return [
        'POST',
        o.notify,
        { ...b, signature: mac('sha256', KEYS.MOMO_SECRET_KEY, line(f, { ...b, accessKey: KEYS.MOMO_ACCESS_KEY })) }
      ];
    }
    if (o.kind === 'zalopay') {
      const data = JSON.stringify({
        app_id: 2553,
        app_trans_id: ref,
        app_time: Date.now(),
        app_user: 'user',
        amount: o.amount,
        embed_data: '{}',
        item: '[]',
        zp_trans_id: o.trans,
        server_time: Date.now(),
        channel: 38,
        merchant_user_id: 'x',
        user_fee_amount: 0,
        discount_amount: 0
      });
      return ['POST', o.notify, { data, mac: mac('sha256', KEYS.ZALOPAY_KEY2, data), type: 1 }];
    }
    const ok = o.state === 'paid';
    const q = {
      vnp_Amount: String(o.amount * 100),
      vnp_BankCode: 'NCB',
      vnp_CardType: 'ATM',
      vnp_OrderInfo: o.info,
      vnp_PayDate: o.payDate ?? stamp(),
      vnp_ResponseCode: ok ? '00' : '24',
      vnp_TmnCode: KEYS.VNPAY_TMN_CODE,
      vnp_TransactionNo: String(o.trans ?? 0),
      vnp_TransactionStatus: ok ? '00' : '02',
      vnp_TxnRef: ref
    };
    const s = new URLSearchParams(Object.entries(q).sort(([a], [b]) => (a < b ? -1 : 1))).toString();
    return ['GET', null, `${s}&vnp_SecureHash=${mac('sha512', KEYS.VNPAY_HASH_SECRET, s)}`];
  };

  const routes = {
    'POST /v2/payment-requests': b => {
      const { amount, cancelUrl, description, orderCode, returnUrl } = b;
      need(
        b.signature ===
          mac(
            'sha256',
            KEYS.PAYOS_CHECKSUM_KEY,
            line(['amount', 'cancelUrl', 'description', 'orderCode', 'returnUrl'], b)
          ),
        'signature'
      );
      need(description.length <= 9, 'description');
      if (get(orderCode)) return { code: '231', desc: 'Đơn thanh toán đã tồn tại' };
      G.orders.set(String(orderCode), {
        kind: 'payos',
        amount,
        description,
        id: `pl${orderCode}`,
        back: returnUrl,
        cancel: cancelUrl,
        state: 'new'
      });
      const data = {
        bin: '970422',
        accountNumber: '123',
        accountName: 'SHOP',
        amount,
        description,
        orderCode,
        currency: 'VND',
        paymentLinkId: `pl${orderCode}`,
        status: 'PENDING',
        checkoutUrl: `${G.url}/page?ref=${orderCode}`,
        qrCode: '000201'
      };
      return { code: '00', desc: 'success', data, signature: mac('sha256', KEYS.PAYOS_CHECKSUM_KEY, sorted(data)) };
    },
    'POST /v2/gateway/api/create': b => {
      need(
        b.signature ===
          mac(
            'sha256',
            KEYS.MOMO_SECRET_KEY,
            line(
              [
                'accessKey',
                'amount',
                'extraData',
                'ipnUrl',
                'orderId',
                'orderInfo',
                'partnerCode',
                'redirectUrl',
                'requestId',
                'requestType'
              ],
              { ...b, accessKey: KEYS.MOMO_ACCESS_KEY }
            )
          ),
        'signature'
      );
      if (get(b.orderId)) return { resultCode: 41, message: 'orderId trùng' };
      G.orders.set(b.orderId, {
        kind: 'momo',
        amount: Number(b.amount),
        requestId: b.requestId,
        info: b.orderInfo,
        notify: b.ipnUrl,
        back: b.redirectUrl,
        state: 'new'
      });
      return {
        partnerCode: b.partnerCode,
        requestId: b.requestId,
        orderId: b.orderId,
        amount: b.amount,
        responseTime: Date.now(),
        message: 'Thành công.',
        resultCode: 0,
        payUrl: `${G.url}/page?ref=${b.orderId}`
      };
    },
    'POST /v2/gateway/api/query': b => {
      if (
        b.signature !==
        mac(
          'sha256',
          KEYS.MOMO_SECRET_KEY,
          line(['accessKey', 'orderId', 'partnerCode', 'requestId'], { ...b, accessKey: KEYS.MOMO_ACCESS_KEY })
        )
      )
        return { resultCode: 11, message: 'Truy cập bị từ chối.' };
      const o = get(b.orderId);
      if (!o) return { resultCode: 42, message: 'orderId không tìm thấy.' };
      const [resultCode, message] = {
        new: [1000, 'Giao dịch đã được khởi tạo, chờ người dùng xác nhận.'],
        paid: [0, 'Thành công.'],
        refused: [1006, 'Giao dịch bị từ chối bởi người dùng.']
      }[o.state];
      return {
        partnerCode: b.partnerCode,
        orderId: b.orderId,
        requestId: b.requestId,
        amount: o.amount,
        transId: o.trans ?? 0,
        resultCode,
        message,
        responseTime: Date.now(),
        refundTrans: []
      };
    },
    'POST /v2/gateway/api/refund': b => {
      need(
        b.signature ===
          mac(
            'sha256',
            KEYS.MOMO_SECRET_KEY,
            line(['accessKey', 'amount', 'description', 'orderId', 'partnerCode', 'requestId', 'transId'], {
              ...b,
              accessKey: KEYS.MOMO_ACCESS_KEY
            })
          ),
        'signature'
      );
      need(!get(b.orderId), 'the refund needs its own orderId');
      need(
        [...G.orders.values()].some(o => o.trans === Number(b.transId)),
        'transId'
      );
      return refund(b.orderId, b.amount, {
        done: { resultCode: 0, message: 'Thành công.', transId: 555 },
        wait: { resultCode: 7002, message: 'Đang được xử lý bởi nhà cung cấp.' },
        unclear: { resultCode: 7002, message: 'Đang được xử lý bởi nhà cung cấp.' },
        no: { resultCode: 1081, message: 'Giao dịch hoàn tiền bị từ chối.' }
      });
    },
    'POST /v2/gateway/api/refund/query': b =>
      ({
        undefined: { resultCode: 42, message: 'không tìm thấy' },
        done: { resultCode: 0, message: 'Thành công.', transId: 556 },
        wait: { resultCode: 7002, message: 'Đang xử lý' },
        unclear: { resultCode: 11, message: 'Truy cập bị từ chối' },
        no: { resultCode: 1080, message: 'Hoàn tiền thất bại' }
      })[G.refunds.get(b.orderId)?.state],
    'POST /v2/create': b => {
      need(
        b.mac ===
          mac(
            'sha256',
            KEYS.ZALOPAY_KEY1,
            [b.app_id, b.app_trans_id, b.app_user, b.amount, b.app_time, b.embed_data, b.item].join('|')
          ),
        'mac'
      );
      need(b.app_trans_id.startsWith(`${stamp().slice(2, 8)}_`), 'app_trans_id must start with today in Vietnam');
      need(Number(b.expire_duration_seconds) >= 300, 'expire');
      need(b.app_trans_id.length <= 40, 'length');
      G.orders.set(b.app_trans_id, {
        kind: 'zalopay',
        amount: Number(b.amount),
        notify: b.callback_url,
        back: JSON.parse(b.embed_data).redirecturl,
        state: 'new'
      });
      return {
        return_code: 1,
        return_message: 'Giao dịch thành công',
        sub_return_code: 1,
        sub_return_message: 'Giao dịch thành công',
        zp_trans_token: 'tok',
        order_url: `${G.url}/page?ref=${b.app_trans_id}`,
        order_token: 't'
      };
    },
    'POST /v2/query': b => {
      if (b.mac !== mac('sha256', KEYS.ZALOPAY_KEY1, [b.app_id, b.app_trans_id, KEYS.ZALOPAY_KEY1].join('|')))
        return { return_code: 2, sub_return_code: -402, return_message: 'mac không hợp lệ' };
      const o = get(b.app_trans_id);
      return !o
        ? { return_code: 2, sub_return_code: -101, return_message: 'không tồn tại' }
        : o.state === 'paid'
          ? {
              return_code: 1,
              sub_return_code: 1,
              return_message: 'ok',
              is_processing: false,
              amount: o.amount,
              zp_trans_id: o.trans,
              server_time: Date.now()
            }
          : o.state === 'refused'
            ? { return_code: 2, sub_return_code: -63, return_message: 'Giao dịch thất bại', is_processing: false }
            : { return_code: 3, sub_return_code: 1, return_message: 'Đang xử lý', is_processing: true };
    },
    'POST /v2/refund': b => {
      need(
        b.mac ===
          mac('sha256', KEYS.ZALOPAY_KEY1, [b.app_id, b.zp_trans_id, b.amount, b.description, b.timestamp].join('|')),
        'mac'
      );
      need(b.m_refund_id.startsWith(`${stamp().slice(2, 8)}_2553_`), 'm_refund_id');
      return refund(b.m_refund_id, Number(b.amount), {
        done: { return_code: 1, return_message: 'ok', refund_id: 777 },
        wait: { return_code: 3, return_message: 'Đang xử lý', refund_id: 777 },
        unclear: { return_code: 3, return_message: 'Đang xử lý', refund_id: 777 },
        no: { return_code: 2, sub_return_code: -13, return_message: 'Quá hạn hoàn tiền' }
      });
    },
    'POST /v2/query_refund': b =>
      ({
        undefined: { return_code: 2, sub_return_code: -101 },
        done: { return_code: 1 },
        wait: { return_code: 3, return_message: 'Đang xử lý' },
        unclear: { return_code: 2, sub_return_code: -401 },
        no: { return_code: 2, sub_return_code: -2 }
      })[G.refunds.get(b.m_refund_id)?.state],
    'POST /merchant_webapi/api/transaction': b => {
      const answer = o => {
        const f = [
          'vnp_ResponseId',
          'vnp_Command',
          'vnp_ResponseCode',
          'vnp_Message',
          'vnp_TmnCode',
          'vnp_TxnRef',
          'vnp_Amount',
          'vnp_BankCode',
          'vnp_PayDate',
          'vnp_TransactionNo',
          'vnp_TransactionType',
          'vnp_TransactionStatus',
          'vnp_OrderInfo',
          ...(b.vnp_Command === 'querydr' ? ['vnp_PromotionCode', 'vnp_PromotionAmount'] : [])
        ];
        const r = {
          vnp_ResponseId: 'r1',
          vnp_Command: b.vnp_Command,
          vnp_TmnCode: b.vnp_TmnCode,
          vnp_TxnRef: b.vnp_TxnRef,
          vnp_Message: 'm',
          ...o
        };
        return { ...r, vnp_SecureHash: mac('sha512', KEYS.VNPAY_HASH_SECRET, f.map(x => r[x] ?? '').join('|')) };
      };
      const own =
        b.vnp_Command === 'querydr'
          ? [
              'vnp_RequestId',
              'vnp_Version',
              'vnp_Command',
              'vnp_TmnCode',
              'vnp_TxnRef',
              'vnp_TransactionDate',
              'vnp_CreateDate',
              'vnp_IpAddr',
              'vnp_OrderInfo'
            ]
          : [
              'vnp_RequestId',
              'vnp_Version',
              'vnp_Command',
              'vnp_TmnCode',
              'vnp_TransactionType',
              'vnp_TxnRef',
              'vnp_Amount',
              'vnp_TransactionNo',
              'vnp_TransactionDate',
              'vnp_CreateBy',
              'vnp_CreateDate',
              'vnp_IpAddr',
              'vnp_OrderInfo'
            ];
      if (b.vnp_SecureHash !== mac('sha512', KEYS.VNPAY_HASH_SECRET, own.map(f => b[f]).join('|')))
        return answer({ vnp_ResponseCode: '97' });
      need(Math.abs(Number(b.vnp_CreateDate) - Number(stamp())) < 200, 'vnp_CreateDate must be Vietnamese time');
      const o = get(b.vnp_TxnRef);
      if (!o || o.state === 'new') return answer({ vnp_ResponseCode: '91' });
      need(String(b.vnp_TransactionDate) === o.created, 'vnp_TransactionDate must repeat vnp_CreateDate');
      if (b.vnp_Command === 'refund') {
        need(b.vnp_TransactionType === (b.vnp_Amount === o.amount * 100 ? '02' : '03'), 'type');
        need(Number(b.vnp_TransactionNo) === o.trans, 'number');
        return refund(b.vnp_RequestId, b.vnp_Amount / 100, {
          done: answer({
            vnp_ResponseCode: '00',
            vnp_Amount: b.vnp_Amount,
            vnp_TransactionNo: '888',
            vnp_TransactionType: b.vnp_TransactionType,
            vnp_TransactionStatus: '05'
          }),
          wait: answer({ vnp_ResponseCode: '94' }),
          no: answer({ vnp_ResponseCode: '95' })
        });
      }
      return answer({
        vnp_ResponseCode: '00',
        vnp_Amount: String(o.amount * 100),
        vnp_BankCode: 'NCB',
        vnp_PayDate: o.payDate ?? stamp(),
        vnp_TransactionNo: String(o.trans ?? 0),
        vnp_TransactionType: '01',
        vnp_TransactionStatus: o.state === 'paid' ? '00' : '02',
        vnp_OrderInfo: o.info
      });
    }
  };
  function refund(ref, amount, answers) {
    G.refundCalls += 1;
    G.refunds.set(ref, { amount, state: G.refundMode });
    if (G.refundMode === 'cut') {
      G.refunds.get(ref).state = 'done';
      return null;
    }
    return answers[G.refundMode];
  }
  /** VNPay learns about an order from the signed address itself. */
  function openVnpay(url) {
    const p = url.searchParams;
    const hash = p.get('vnp_SecureHash');
    p.delete('vnp_SecureHash');
    need(
      hash ===
        mac(
          'sha512',
          KEYS.VNPAY_HASH_SECRET,
          new URLSearchParams([...p].sort(([a], [b]) => (a < b ? -1 : 1))).toString()
        ),
      'signature'
    );
    need(
      Math.abs(Number(p.get('vnp_CreateDate')) - Number(stamp())) < 10000 &&
        /^[A-Za-z0-9 ]+$/.test(p.get('vnp_OrderInfo')) &&
        /^\w{1,100}$/.test(p.get('vnp_TxnRef')),
      'fields'
    );
    const ref = p.get('vnp_TxnRef');
    if (!get(ref))
      G.orders.set(ref, {
        kind: 'vnpay',
        amount: Number(p.get('vnp_Amount')) / 100,
        info: p.get('vnp_OrderInfo'),
        back: p.get('vnp_ReturnUrl'),
        created: p.get('vnp_CreateDate'),
        state: 'new'
      });
    return ref;
  }
  G.openVnpay = url => openVnpay(new URL(url));

  const server = createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const url = new URL(req.url, G.url);
    const key = `${req.method} ${url.pathname}`;
    const json = (status, o) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (G.down) {
      req.socket.destroy();
      return;
    }
    try {
      if (url.pathname === '/paymentv2/vpcpay.html' || url.pathname === '/page') {
        const ref = url.pathname === '/page' ? url.searchParams.get('ref') : openVnpay(url);
        const o = get(ref);
        if (url.searchParams.get('do')) {
          if (url.searchParams.get('do') === 'pay') G.pay(ref);
          else G.refuse(ref);
          const extra = o.kind === 'vnpay' ? G.message(ref)[2] : 'x=1';
          res.writeHead(302, { location: o.back + (o.back.includes('?') ? '&' : '?') + extra });
          res.end();
          return;
        }
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(
          `<title>Cổng thử ${o.kind}</title><body style="font:18px system-ui;padding:3rem"><h1>Cổng thử: ${o.kind}</h1><p>${o.amount.toLocaleString('vi-VN')} đ</p><p><a id="pay" href="/page?ref=${ref}&do=pay">Trả tiền</a></p><p><a id="no" href="/page?ref=${ref}&do=no">Hủy</a></p>`
        );
        return;
      }
      const one = /^\/v2\/payment-requests\/(\d+)(\/cancel)?$/.exec(url.pathname);
      if (one) {
        const o = get(one[1]);
        if (!o) {
          json(200, { code: '101', desc: 'Không tìm thấy' });
          return;
        }
        if (one[2]) o.state = 'canceled';
        const data = {
          id: o.id,
          orderCode: Number(one[1]),
          amount: o.amount,
          amountPaid: o.paid ?? 0,
          amountRemaining: o.amount - (o.paid ?? 0),
          status: { new: 'PENDING', paid: 'PAID', canceled: 'CANCELLED', refused: 'CANCELLED' }[o.state],
          createdAt: new Date().toISOString(),
          transactions: o.trans
            ? [
                {
                  reference: `FT${o.trans}`,
                  amount: o.paid,
                  accountNumber: '1',
                  description: 'x',
                  transactionDateTime: new Date().toISOString(),
                  virtualAccountName: null,
                  virtualAccountNumber: null,
                  counterAccountBankId: null,
                  counterAccountBankName: null,
                  counterAccountName: null,
                  counterAccountNumber: null
                }
              ]
            : [],
          cancellationReason: null,
          canceledAt: null
        };
        const text = Object.keys(data)
          .sort()
          .map(
            k =>
              `${k}=${Array.isArray(data[k]) ? JSON.stringify(data[k].map(t => Object.fromEntries(Object.entries(t).sort(([a], [b]) => (a < b ? -1 : 1))))) : (data[k] ?? '')}`
          )
          .join('&');
        json(200, { code: '00', desc: 'success', data, signature: mac('sha256', KEYS.PAYOS_CHECKSUM_KEY, text) });
        return;
      }
      if (!routes[key]) {
        json(404, { error: key });
        return;
      }
      const body = req.headers['content-type']?.includes('json')
        ? JSON.parse(raw)
        : Object.fromEntries(new URLSearchParams(raw));
      const out = routes[key](body);
      if (out === null) {
        req.socket.destroy();
        return;
      }
      json(200, out);
    } catch (e) {
      G.log.push(`${key}: ${e.message}`);
      json(400, {
        code: '99',
        desc: e.message,
        resultCode: 20,
        message: e.message,
        return_code: 2,
        return_message: e.message
      });
    }
  });
  await new Promise(r => {
    server.listen(port, host, r);
  });
  G.url = process.env.GATEWAYS_URL || `http://127.0.0.1:${server.address().port}`;
  G.env = {
    PAYOS_URL: G.url,
    MOMO_URL: G.url,
    ZALOPAY_URL: G.url,
    VNPAY_PAY_URL: `${G.url}/paymentv2/vpcpay.html`,
    VNPAY_API_URL: `${G.url}/merchant_webapi/api/transaction`
  };
  G.close = () =>
    new Promise(r => {
      server.closeAllConnections();
      server.close(r);
    });
  return G;
}
if (process.argv[1] === import.meta.filename)
  startGateways({ port: 4300, host: '0.0.0.0' }).then(g => console.log(g.url));
