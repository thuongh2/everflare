import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { refreshSetting } from '@evershop/evershop/setting/services';
import { DEFAULTS, email, fail, integer, pool, saved, settings, text } from '../lib/core.js';

const NUMBERS = {
  renewalLeadDays: [0, 60],
  graceDays: [0, 90],
  usageDueDays: [0, 90],
  incompleteDays: [1, 30],
  seatsWithoutPlan: [1, 1000],
  orderRetentionYears: [3, 30],
  complaintDays: [1, 30],
  loginLogMonths: [12, 60],
  aiShopDailyLimit: [0, 100000],
  zaloMonthlyLimit: [0, 10000000],
  payHoldMinutes: [20, 10080],
  smtpPort: [1, 65535]
};
const FLAGS = [
  'aiAdminEnabled',
  'aiShopEnabled',
  'mcpEnabled',
  'bankOrders',
  ...['payos', 'vnpay', 'momo', 'zalopay'].flatMap(p => [`${p}Orders`, `${p}Plans`]),
  'vnpayLive',
  'momoLive',
  'zalopayLive'
];
const SECRETS = [
  'payosApiKey',
  'payosChecksumKey',
  'xinvoiceAppSecret',
  'aiApiKey',
  'telegramToken',
  'zaloToken',
  'googleClientSecret',
  'facebookAppSecret',
  'momoAccessKey',
  'momoSecretKey',
  'zalopayKey1',
  'zalopayKey2',
  'vnpaySecret',
  'smtpPassword'
];
const CHATS = { telegramChats: /^(-?\d{1,20}|@\w{4,40})$/, zaloChats: /^[\w.-]{1,64}$/ };
/** Who runs the store. Shown to customers, never secret. */
const LEGAL = [
  'legalName',
  'legalRep',
  'legalRegNo',
  'legalRegDate',
  'legalRegPlace',
  'legalTaxCode',
  'legalAddress',
  'legalPhone',
  'legalEmail',
  'moitUrl',
  'dpoName',
  'dpoContact',
  'dataPlace'
];
const TEXTS = {
  payosClientId: 200,
  payosApiKey: 500,
  payosChecksumKey: 500,
  xinvoiceAppId: 200,
  xinvoiceAppSecret: 500,
  xinvoiceSeries: 7,
  xinvoiceUrl: 300,
  bankInstructions: 2000,
  aiApiKey: 500,
  aiModel: 200,
  aiBaseUrl: 300,
  aiShopNote: 2000,
  telegramToken: 200,
  zaloToken: 200,
  googleClientId: 200,
  googleClientSecret: 200,
  facebookAppId: 100,
  facebookAppSecret: 200,
  momoPartnerCode: 100,
  momoAccessKey: 200,
  momoSecretKey: 200,
  zalopayAppId: 20,
  zalopayKey1: 200,
  zalopayKey2: 200,
  vnpayTmnCode: 50,
  vnpaySecret: 200,
  vnpayPayUrl: 300,
  vnpayApiUrl: 300,
  smtpHost: 200,
  smtpUser: 200,
  smtpPassword: 300,
  smtpFrom: 200,
  ...Object.fromEntries(LEGAL.map(k => [k, 300]))
};
const ENV = {
  payosClientId: 'PAYOS_CLIENT_ID',
  payosApiKey: 'PAYOS_API_KEY',
  payosChecksumKey: 'PAYOS_CHECKSUM_KEY',
  xinvoiceAppId: 'XINVOICE_APP_ID',
  xinvoiceAppSecret: 'XINVOICE_APP_SECRET',
  xinvoiceSeries: 'XINVOICE_SERIES',
  xinvoiceUrl: 'XINVOICE_URL',
  aiApiKey: 'AI_API_KEY',
  aiModel: 'AI_MODEL',
  aiBaseUrl: 'AI_BASE_URL',
  telegramToken: 'TELEGRAM_BOT_TOKEN',
  zaloToken: 'ZALO_BOT_TOKEN',
  googleClientId: 'GOOGLE_CLIENT_ID',
  googleClientSecret: 'GOOGLE_CLIENT_SECRET',
  facebookAppId: 'FACEBOOK_APP_ID',
  facebookAppSecret: 'FACEBOOK_APP_SECRET',
  momoPartnerCode: 'MOMO_PARTNER_CODE',
  momoAccessKey: 'MOMO_ACCESS_KEY',
  momoSecretKey: 'MOMO_SECRET_KEY',
  zalopayAppId: 'ZALOPAY_APP_ID',
  zalopayKey1: 'ZALOPAY_KEY1',
  zalopayKey2: 'ZALOPAY_KEY2',
  vnpayTmnCode: 'VNPAY_TMN_CODE',
  vnpaySecret: 'VNPAY_HASH_SECRET',
  vnpayPayUrl: 'VNPAY_LIVE_PAY_URL',
  vnpayApiUrl: 'VNPAY_LIVE_API_URL',
  smtpHost: 'SMTP_HOST',
  smtpUser: 'SMTP_USER',
  smtpPassword: 'SMTP_PASSWORD',
  smtpFrom: 'SMTP_FROM'
};

/** A key saved in the admin wins; otherwise the environment variable is used. */
export const credential = name => settings()[name] || process.env[ENV[name]] || '';

export function readConfig() {
  const s = settings();
  const out = Object.fromEntries(Object.keys(NUMBERS).map(k => [k, s[k]]));
  out.einvoiceMode = s.einvoiceMode;
  out.orderVatRate = s.orderVatRate;
  for (const k of ['aiProvider', ...FLAGS, 'aiShopNote', 'telegramChats', 'zaloChats', 'notifyEvents']) out[k] = s[k];
  for (const k of LEGAL) out[k] = s[k] ?? '';
  out.baseUrl = getBaseUrl();
  out.bankInstructions = s.bankInstructions ?? '';
  // Secrets never leave the server: the screen only learns that one is set, and its last characters.
  out.keys = Object.fromEntries(
    Object.keys(ENV).map(k => {
      const value = credential(k);
      const from = s[k] ? 'admin' : value ? 'env' : 'none';
      return [k, SECRETS.includes(k) ? { from, hint: value.length > 8 ? value.slice(-4) : '' } : { from, value }];
    })
  );
  return out;
}

function chats(value, key) {
  if (!Array.isArray(value) || value.length > 20) fail(400, 'INVALID_INPUT', `${key} must be a list of up to 20`);
  const list = value.map(c => ({
    id: CHATS[key].test(c?.id ?? '') ? c.id : fail(400, 'BAD_CHAT_ID'),
    name: text(c.name, 'name', 100)
  }));
  return list.filter((c, i) => list.findIndex(o => o.id === c.id) === i);
}
function events(value) {
  const ok =
    value &&
    typeof value === 'object' &&
    Object.entries(value).every(
      ([k, v]) => /^[a-z_]{1,30}$/.test(k) && Array.isArray(v) && v.every(c => ['telegram', 'zalo'].includes(c))
    );
  return ok && Object.keys(value).length <= 50 ? value : fail(400, 'INVALID_INPUT', 'notifyEvents is not valid');
}

/** Only the fields that are sent change. An empty text field goes back to the environment variable or default. */
export async function saveConfig(body) {
  const next = { ...saved() };
  for (const [key, value] of Object.entries(body)) {
    if (NUMBERS[key]) next[key] = integer(value, key, ...NUMBERS[key]);
    else if (key === 'einvoiceMode')
      next[key] = ['draft', 'issue'].includes(value)
        ? value
        : fail(400, 'INVALID_INPUT', 'einvoiceMode must be draft or issue');
    else if (key === 'aiProvider')
      next[key] = ['openrouter', 'custom'].includes(value)
        ? value
        : fail(400, 'INVALID_INPUT', 'aiProvider must be openrouter or custom');
    else if (FLAGS.includes(key)) next[key] = value === true;
    else if (CHATS[key]) next[key] = chats(value, key);
    else if (key === 'notifyEvents') next[key] = events(value);
    else if (key === 'orderVatRate')
      next[key] = ['', '0%', '5%', '8%', '10%', 'KCT', 'KKKNT'].includes(value)
        ? value
        : fail(400, 'INVALID_INPUT', 'orderVatRate is not supported');
    else if (Object.hasOwn(TEXTS, key)) {
      const v = text(value, key, TEXTS[key], { required: false });
      if (v === null) {
        delete next[key];
        continue;
      }
      if (key === 'xinvoiceSeries' && !/^\d[CK]\d{2}[TM][A-Za-z0-9]{2}$/.test(v))
        fail(400, 'INVALID_INPUT', 'The invoice series must look like 1C26TAA');
      if (key === 'smtpFrom' && !/^([^<>\r\n]{0,100}<)?[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>?$/.test(v))
        fail(400, 'INVALID_INPUT', 'The sender must look like: Tên cửa hàng <shop@example.com>');
      if (key === 'moitUrl' && !/^https?:\/\/([a-z0-9-]+\.)*(online\.gov\.vn|dichvucong\.gov\.vn)\//i.test(v))
        fail(400, 'BAD_MOIT_URL');
      if (key === 'legalEmail') email(v, 'legalEmail');
      if (key === 'legalTaxCode' && !/^\d{10}(-?\d{3})?$|^\d{12}$/.test(v)) fail(400, 'BAD_TAX_CODE');
      if (key === 'zalopayAppId' && !/^\d+$/.test(v)) fail(400, 'INVALID_INPUT', 'The ZaloPay App ID has digits only');
      if (['vnpayPayUrl', 'vnpayApiUrl'].includes(key) && !(URL.canParse(v) && new URL(v).protocol === 'https:'))
        fail(400, 'INVALID_INPUT', 'The VNPay address must start with https://');
      if (['xinvoiceUrl', 'aiBaseUrl'].includes(key)) {
        if (!URL.canParse(v) || !['http:', 'https:'].includes(new URL(v).protocol))
          fail(400, 'INVALID_INPUT', 'The server address must start with http:// or https://');
        next[key] = v.replace(/\/+$/, '');
        continue;
      }
      next[key] = v;
    } else fail(400, 'INVALID_INPUT', `Unknown setting ${key}`);
  }
  await pool.query(
    `INSERT INTO setting (name, value, is_json) VALUES ('vnSaas', $1, TRUE) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, is_json = TRUE`,
    [JSON.stringify(next)]
  );
  await refreshSetting();
  return readConfig();
}
export { DEFAULTS };
