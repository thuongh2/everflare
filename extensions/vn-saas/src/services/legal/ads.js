import { error } from '@evershop/evershop/lib/log';
import { fail, one, pool, uuid } from '../../lib/core.js';
import { mailReady, sendMail } from '../mail.js';
import { addConsent, mayAdvertise } from './consent.js';
import { termsVersion } from './policies.js';
import { shop } from './shop.js';

/** Why an advertising email may not go out now, or null. Decree 91/2020: consent first, sender named, at most 3 in 24 hours. */
export async function adBlocked(email, customerId) {
  if (!(await mayAdvertise(email, customerId))) return { skip: true, why: 'Khách chưa đồng ý nhận quảng cáo' };
  const { n } = await one(
    pool,
    `SELECT count(*)::int n FROM vn_ad_mail WHERE lower(email) = lower($1) AND sent_at > now() - interval '24 hours'`,
    [email]
  );
  if (n >= 3) return { skip: true, why: 'Khách đã nhận 3 thư quảng cáo trong 24 giờ' };
  const s = shop();
  if (!s.name || !s.phone || !s.email || !s.address)
    return {
      skip: false,
      why: 'Thư quảng cáo phải có tên, điện thoại, email, địa chỉ của cửa hàng. Điền ở Cài đặt, Pháp lý'
    };
  return null;
}
const label = subject => (/^\s*\[(QC|AD)\]/i.test(subject) ? subject.trim() : `[QC] ${subject}`);
const foot = (s, link) =>
  `\n\nThư quảng cáo từ ${s.name}\nĐiện thoại: ${s.phone}\nEmail: ${s.email}\nĐịa chỉ: ${s.address}\nWebsite: ${s.url}\n\nKhông muốn nhận quảng cáo cho mọi sản phẩm của cửa hàng nữa? Bấm để từ chối: ${link}`;
/** What will be sent, for a trial run. */
export const adPreview = ({ subject, text }) => ({
  subject: label(subject),
  text: text + foot(shop(), `${shop().url}/khong-nhan-quang-cao/…`)
});

export async function sendAd({ to, customerId, subject, text }) {
  const m = await one(
    pool,
    'INSERT INTO vn_ad_mail (email, customer_id, subject) VALUES ($1,$2,$3) RETURNING mail_id, uuid',
    [to, customerId ?? null, label(subject).slice(0, 255)]
  );
  const s = shop();
  try {
    await sendMail({
      to,
      subject: label(subject),
      text: text + foot(s, `${s.url}/khong-nhan-quang-cao/${m.uuid}`),
      headers: {
        'List-Unsubscribe': `<${s.url}/api/privacy/ads/${m.uuid}/stop>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
      }
    });
  } catch (e) {
    await pool.query('DELETE FROM vn_ad_mail WHERE mail_id = $1', [m.mail_id]);
    throw e;
  }
}
/** The link in the mail. It works without signing in, at once, and is confirmed one time. */
export async function stopAds(id, request) {
  const m = await one(
    pool,
    'UPDATE vn_ad_mail SET stopped_at = COALESCE(stopped_at, now()) WHERE uuid = $1 RETURNING *',
    [uuid(id)]
  );
  if (!m) fail(404, 'NOT_FOUND');
  // Already refused: nothing to add. Someone who agreed again after this mail and uses its link still means no.
  if (!(await mayAdvertise(m.email, m.customer_id))) return { stopped: true };
  await addConsent(
    {
      purpose: 'marketing',
      granted: false,
      version: (await termsVersion()) ?? 'none',
      source: 'email',
      customerId: m.customer_id,
      email: m.email
    },
    request
  );
  if (mailReady()) {
    const at = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    sendMail({
      to: m.email,
      subject: 'Đã nhận yêu cầu từ chối quảng cáo',
      text: `Cửa hàng đã nhận yêu cầu của bạn lúc ${at} và ngừng gửi quảng cáo từ thời điểm đó. Bạn vẫn nhận thư về đơn hàng của mình.`
    }).catch(error);
  }
  return { stopped: true };
}
export const forgetOldAds = () => pool.query(`DELETE FROM vn_ad_mail WHERE sent_at < now() - interval '2 years'`);
