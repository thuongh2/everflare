import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { getSettingSync } from '@evershop/evershop/setting/services';
import { settings } from '../../lib/core.js';
import { credential, readConfig } from '../config.js';
import { usable } from '../pay/providers.js';

/** Who runs this store, as the law wants it shown. */
export function shop() {
  const s = settings();
  return {
    store: String(getSettingSync('storeName', '') || ''),
    url: getBaseUrl(),
    name: s.legalName || '',
    rep: s.legalRep || '',
    regNo: s.legalRegNo || '',
    regDate: s.legalRegDate || '',
    regPlace: s.legalRegPlace || '',
    tax: s.legalTaxCode || '',
    address: s.legalAddress || '',
    phone: s.legalPhone || '',
    email: s.legalEmail || '',
    moitUrl: s.moitUrl || '',
    dpoName: s.dpoName || '',
    dpoContact: s.dpoContact || '',
    dataPlace: s.dataPlace || '',
    complaintDays: s.complaintDays,
    orderYears: Math.max(3, s.orderRetentionYears),
    logMonths: s.loginLogMonths
  };
}
const NEEDED = {
  name: 'Tên doanh nghiệp hoặc hộ kinh doanh',
  rep: 'Người đại diện',
  regNo: 'Số đăng ký kinh doanh',
  regDate: 'Ngày cấp',
  regPlace: 'Nơi cấp',
  tax: 'Mã số thuế',
  address: 'Địa chỉ',
  phone: 'Điện thoại',
  email: 'Email'
};
export const missing = (s = shop()) =>
  Object.keys(NEEDED)
    .filter(k => !s[k])
    .map(k => NEEDED[k]);

/** Who else receives personal data, worked out from what is switched on now. `abroad`: runs outside Vietnam. */
export function receivers() {
  const s = settings();
  const config = readConfig();
  const list = [{ name: 'Đơn vị vận chuyển', gets: 'tên, điện thoại, địa chỉ nhận hàng', why: 'giao hàng' }];
  const add = (on, name, gets, why, abroad) => {
    if (on) list.push({ name, gets, why, ...(abroad ? { abroad } : {}) });
  };
  const pays = new Set(['Orders', 'Plans'].flatMap(k => usable(k).map(p => p.code)));
  for (const [code, name] of [
    ['payos', 'payOS'],
    ['vnpay', 'VNPAY'],
    ['momo', 'MoMo'],
    ['zalopay', 'ZaloPay']
  ])
    add(pays.has(code), name, 'mã đơn, số tiền', 'thanh toán');
  add(
    credential('xinvoiceAppId') && credential('xinvoiceAppSecret'),
    'Xinvoice',
    'tên, địa chỉ, email, mã số thuế người mua, hàng đã mua',
    'xuất hóa đơn điện tử'
  );
  add(
    credential('googleClientId') && credential('googleClientSecret'),
    'Google (đăng nhập)',
    'việc bạn đăng nhập vào cửa hàng, khi bạn chọn cách này',
    'đăng nhập',
    'Hoa Kỳ'
  );
  add(
    credential('facebookAppId') && credential('facebookAppSecret'),
    'Facebook (đăng nhập)',
    'việc bạn đăng nhập vào cửa hàng, khi bạn chọn cách này',
    'đăng nhập',
    'Hoa Kỳ'
  );
  const ownAi = s.aiProvider === 'custom';
  add(
    credential('aiModel') && (ownAi ? credential('aiBaseUrl') : credential('aiApiKey')),
    ownAi ? 'Máy chủ AI của cửa hàng' : 'OpenRouter và nhà cung cấp mô hình AI',
    s.aiShopEnabled
      ? 'nội dung bạn nhắn cho trợ lý AI, thông tin đơn hàng khi nhân viên hỏi trợ lý'
      : 'thông tin đơn hàng khi nhân viên hỏi trợ lý',
    'trợ lý AI',
    ownAi ? undefined : 'Hoa Kỳ và nước đặt máy chủ của mô hình'
  );
  add(
    s.mcpEnabled,
    'Ứng dụng AI do nhân viên kết nối (Claude, Codex…)',
    'thông tin đơn hàng, khách hàng theo quyền được cấp',
    'quản lý cửa hàng',
    'Hoa Kỳ'
  );
  add(
    credential('telegramToken') && s.telegramChats.length,
    'Telegram',
    'tên khách, hàng đã mua, số tiền',
    'báo đơn cho nhân viên',
    'máy chủ ngoài Việt Nam'
  );
  add(
    credential('zaloToken') && s.zaloChats.length,
    'Zalo',
    'tên khách, hàng đã mua, số tiền',
    'báo đơn cho nhân viên'
  );
  add(
    config.keys.smtpHost.value,
    `Dịch vụ email (${config.keys.smtpHost.value})`,
    'email, tên, nội dung thư',
    'gửi email',
    /\.vn$/i.test(config.keys.smtpHost.value) ? undefined : 'cần xác nhận nơi đặt máy chủ'
  );
  add(
    getSettingSync('gaMeasurementId', ''),
    'Google Analytics',
    'trang đã xem, thiết bị, chỉ khi bạn đồng ý',
    'thống kê truy cập',
    'Hoa Kỳ'
  );
  return list;
}
