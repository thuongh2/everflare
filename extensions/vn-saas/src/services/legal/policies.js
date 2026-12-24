import { fail, one, pool, rows, text, tx } from '../../lib/core.js';
import { receivers, shop } from './shop.js';

const gap = (value, what) => value || `[điền ${what}]`;
const contact = s =>
  `${gap(s.phone, 'điện thoại')}, email ${gap(s.email, 'email')}, địa chỉ ${gap(s.address, 'địa chỉ')}`;

/** First drafts. Facts come from the store's settings. What only the owner knows is left as [điền …], and a text with such a gap cannot be published. */
const DRAFTS = {
  'dieu-khoan': [
    'Điều khoản mua bán',
    s => `Website ${s.url} do ${gap(s.name, 'tên doanh nghiệp')} quản lý (sau đây là "cửa hàng"). Điều khoản này áp dụng cho mọi đơn đặt trên website.

## Quyền và nghĩa vụ của cửa hàng
- Cung cấp thông tin hàng hóa, giá và chi phí chính xác, đầy đủ.
- Giao đúng hàng đã xác nhận. Nhận lại hàng khi giao không đúng nội dung đã công bố, quảng cáo hoặc đã giao kết.
- Bảo đảm chất lượng, nguồn gốc hàng hóa, xuất hóa đơn và nộp thuế theo quy định.
- Bảo vệ thông tin của người mua theo Chính sách bảo mật.
- Tiếp nhận và giải quyết khiếu nại đúng thời hạn đã công bố.
- Từ chối đơn có dấu hiệu gian lận hoặc vi phạm pháp luật và báo cho người mua.

## Quyền và nghĩa vụ của người mua
- Được xem lại, sửa hàng, số lượng, địa chỉ, tổng tiền trước khi đặt.
- Cung cấp thông tin đúng để giao hàng, thanh toán đúng hạn.
- Đổi trả, khiếu nại theo chính sách đã công bố.
- Không dùng website để vi phạm pháp luật.

## Đặt hàng và giao kết hợp đồng
- Người mua xem lại đơn, đồng ý điều khoản rồi bấm đặt hàng. Cửa hàng xác nhận đơn qua website hoặc email.
- Đơn hàng xem lại được trong tài khoản hoặc trang tra cứu đơn.
- Người dưới 18 tuổi cần có sự đồng ý của cha mẹ hoặc người giám hộ khi mua hàng.

## Điều kiện và giới hạn
- Khu vực bán: [điền khu vực, ví dụ toàn quốc]. Thời gian nhận đơn: [điền thời gian].
- Đơn đã nhận có thể bị hủy khi hết hàng hoặc sai giá rõ ràng. Cửa hàng báo ngay và hoàn đủ số tiền đã trả.

## Giải quyết tranh chấp
Hai bên thương lượng trước. Nếu không thành, người mua có quyền yêu cầu hòa giải, gửi cơ quan bảo vệ người tiêu dùng hoặc khởi kiện tại Tòa án theo pháp luật Việt Nam.`
  ],
  'bao-mat': [
    'Chính sách bảo mật',
    s => `${gap(s.name, 'tên doanh nghiệp')} là bên kiểm soát dữ liệu cá nhân thu thập trên ${s.url}. Liên hệ: ${contact(s)}.${s.dpoName ? ` Phụ trách bảo vệ dữ liệu: ${s.dpoName}, ${gap(s.dpoContact, 'liên hệ người phụ trách')}.` : ''}

## Thu thập gì và để làm gì
- Tên, email, điện thoại, địa chỉ: tạo tài khoản, xử lý, giao đơn, xuất hóa đơn, hỗ trợ sau bán.
- Đơn hàng và trạng thái thanh toán: thực hiện hợp đồng, kế toán, giải quyết khiếu nại. Cửa hàng không lưu số thẻ hay mật khẩu ngân hàng.
- Địa chỉ IP, cổng, thiết bị, thời điểm đăng nhập: bảo vệ tài khoản và lưu nhật ký theo pháp luật an ninh mạng.
- Nội dung bạn gửi qua biểu mẫu, bình luận, trợ lý AI: trả lời bạn.
- Email để gửi quảng cáo, và dữ liệu thống kê truy cập: chỉ khi bạn đồng ý riêng cho từng mục đích.

## Phạm vi sử dụng và bên được nhận
Cửa hàng không bán dữ liệu cá nhân. Dữ liệu chỉ được chuyển cho:
${receivers()
  .map(
    r =>
      `- ${r.name}: ${r.gets}, để ${r.why}${r.abroad ? ` (${/^cần/.test(r.abroad) ? `[điền nơi đặt máy chủ của ${r.name}]` : `xử lý tại ${r.abroad}`})` : ''}.`
  )
  .join('\n')}
- Cơ quan nhà nước có thẩm quyền khi có yêu cầu đúng quy định.

## Thời gian và nơi lưu trữ
- Tài khoản: đến khi bạn yêu cầu xóa.
- Đơn hàng: ${s.orderYears} năm theo quy định về thương mại điện tử và kế toán, sau đó xóa tên và liên hệ nếu bạn đã yêu cầu xóa tài khoản.
- Nhật ký đăng nhập: ${s.logMonths} tháng. Trò chuyện với trợ lý AI: 30 ngày.
- Nơi lưu: ${gap(s.dataPlace, 'nơi đặt máy chủ, ví dụ trung tâm dữ liệu tại Hà Nội')}.

## Biện pháp bảo vệ
Mật khẩu được lưu dạng băm, truyền dữ liệu qua kết nối mã hóa, nhân viên chỉ xem phần được phân quyền và mọi thay đổi đều có nhật ký.

## Quyền của bạn
- Xem, tải, sửa dữ liệu, rút lại đồng ý và yêu cầu xóa ngay trong Tài khoản, mục Quyền riêng tư.
- Không có tài khoản: gửi yêu cầu tại ${s.url}/yeu-cau.
- Cửa hàng phản hồi trong 2 ngày làm việc. Thời hạn thực hiện: xem, sửa, cung cấp dữ liệu 10 ngày; rút đồng ý, hạn chế, phản đối 15 ngày; xóa 20 ngày. Các hạn này có thể dài hơn khi phải làm việc với bên nhận dữ liệu và bạn sẽ được báo lý do.
- Bạn có quyền khiếu nại, khởi kiện và yêu cầu bồi thường theo pháp luật. Rút đồng ý không ảnh hưởng đến việc xử lý trước đó.

## Khi có sự cố
Nếu dữ liệu bị lộ, mất có thể gây hại cho bạn, cửa hàng báo cơ quan chuyên trách trong 72 giờ kể từ khi phát hiện và báo cho bạn.`
  ],
  'khieu-nai': [
    'Phản ánh và khiếu nại',
    s => `## Gửi ở đâu
- Trực tuyến: ${s.url}/yeu-cau. Bạn nhận được mã để theo dõi.
- Hoặc: ${contact(s)}.

## Các bước
- Bạn gửi nội dung kèm số đơn, hình ảnh nếu có.
- Cửa hàng phản hồi ban đầu trong 2 ngày làm việc.
- Cửa hàng xác minh, đề xuất cách giải quyết và trả lời bằng email.

## Thời hạn giải quyết dự kiến
- Hàng lỗi, sai, thiếu, chậm giao, hoàn tiền: ${s.complaintDays} ngày.
- Yêu cầu về dữ liệu cá nhân: theo Chính sách bảo mật.
- Báo nội dung, hàng hóa vi phạm pháp luật: xử lý trong 24 giờ.

Nếu chưa đồng ý với cách giải quyết, bạn có thể gửi cơ quan bảo vệ quyền lợi người tiêu dùng hoặc khởi kiện.`
  ],
  'gia-thanh-toan': [
    'Giá và thanh toán',
    () => `## Giá
- Giá trên website [chọn: đã gồm / chưa gồm] thuế giá trị gia tăng.
- Phí vận chuyển được tính riêng và hiện rõ trước khi bạn đặt hàng, cùng thuế, giảm giá và tổng tiền.
- Mã giảm giá có điều kiện và hạn dùng ghi kèm mã.

## Cách thanh toán
- Các cách đang nhận hiện ở bước thanh toán. Với cổng thanh toán, bạn trả tiền trên trang của cổng, cửa hàng không thấy thông tin thẻ.
- Chuyển khoản: ghi đúng nội dung chuyển khoản để đơn được xác nhận.

## Hoàn tiền
Tiền được hoàn qua cách bạn đã thanh toán, hoặc vào tài khoản ngân hàng bạn cung cấp, trong [điền số ngày] ngày làm việc kể từ khi cửa hàng đồng ý hoàn.`
  ],
  'giao-hang': [
    'Chính sách giao hàng',
    () => `- Khu vực giao: [điền khu vực].
- Đơn vị giao: [điền đơn vị vận chuyển].
- Thời gian dự kiến: nội thành [điền số ngày] ngày, tỉnh khác [điền số ngày] ngày kể từ khi đơn được xác nhận.
- Phí giao: hiện ở bước đặt hàng theo địa chỉ nhận.
- Khi nhận, bạn được kiểm tra bên ngoài và đối chiếu số lượng, loại hàng. [điền có hay không cho thử hàng].
- Nếu giao chậm, cửa hàng báo bạn thời gian mới. Bạn có quyền hủy đơn chưa giao và nhận lại đủ số tiền đã trả.
- Hàng mất hoặc hỏng khi vận chuyển do cửa hàng chịu trách nhiệm với bạn.`
  ],
  'doi-tra': [
    'Đổi trả và hoàn tiền',
    () => `## Khi nào được đổi trả
- Giao sai, thiếu, lỗi, hoặc không đúng mô tả: đổi hoặc hoàn đủ tiền, cửa hàng chịu phí gửi lại.
- Không vừa, đổi ý: trong [điền số ngày] ngày kể từ khi nhận, hàng còn mới, đủ tem, hộp. Phí gửi lại do [chọn: người mua / cửa hàng] trả.
- Không áp dụng cho: [điền loại hàng, hoặc ghi không có].

## Các bước
- Gửi yêu cầu trên website kèm số đơn và hình ảnh.
- Cửa hàng trả lời và hướng dẫn gửi hàng.
- Sau khi nhận và kiểm tra hàng, cửa hàng đổi hoặc hoàn tiền trong [điền số ngày] ngày làm việc.`
  ],
  'hien-thi': [
    'Thứ tự hiển thị hàng hóa',
    () => `- Trang danh mục sắp xếp theo thứ tự cửa hàng đặt. Bạn có thể đổi sang giá, tên trong ô sắp xếp.
- Kết quả tìm kiếm dựa trên mức khớp với từ khóa.
- Mục nổi bật, bộ sưu tập do cửa hàng chọn. Cửa hàng không nhận tiền để ưu tiên hiển thị cho bên khác.
- Trợ lý AI tìm trong hàng đang bán theo nội dung bạn hỏi và có thể sai. Hãy xem lại trang sản phẩm.`
  ]
};
export const SLUGS = Object.keys(DRAFTS);
const known = slug => (Object.hasOwn(DRAFTS, slug ?? '') ? slug : fail(404, 'NOT_FOUND'));
const draftOf = slug => ({ title: DRAFTS[slug][0], body: DRAFTS[slug][1](shop()) });

const LATEST =
  'SELECT DISTINCT ON (slug) slug, version, title, body, published_at AS "publishedAt" FROM vn_policy ORDER BY slug, version DESC';
export async function listPolicies() {
  const live = Object.fromEntries((await rows(pool, LATEST)).map(p => [p.slug, p]));
  const own = Object.fromEntries(
    (await rows(pool, 'SELECT slug, title, body FROM vn_policy_draft')).map(p => [p.slug, p])
  );
  return SLUGS.map(slug => {
    const { title, body } = own[slug] ?? live[slug] ?? draftOf(slug);
    return {
      id: slug,
      title,
      body,
      edited: Boolean(own[slug]),
      version: live[slug]?.version ?? null,
      publishedAt: live[slug]?.publishedAt ?? null,
      gaps: gapsIn(body)
    };
  });
}
export const gapsIn = body => [...body.matchAll(/\[(?:điền|chọn)[^\]]*\]/gi)].map(m => m[0]);

export async function savePolicy(slug, body, who) {
  known(slug);
  if (body.reset === true) {
    await pool.query('DELETE FROM vn_policy_draft WHERE slug = $1', [slug]);
    return { ...draftOf(slug), gaps: gapsIn(draftOf(slug).body) };
  }
  const title = text(body.title, 'title', 200);
  const content = text(body.body, 'body', 30000);
  if (body.publish !== true) {
    await pool.query(
      'INSERT INTO vn_policy_draft (slug, title, body) VALUES ($1,$2,$3) ON CONFLICT (slug) DO UPDATE SET title = $2, body = $3, updated_at = now()',
      [slug, title, content]
    );
    return { gaps: gapsIn(content) };
  }
  if (gapsIn(content).length) fail(409, 'POLICY_HAS_GAPS');
  return tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(7120091)');
    const p = await one(
      c,
      `INSERT INTO vn_policy (slug, version, title, body, published_by) SELECT $1::varchar, COALESCE(max(version), 0) + 1, $2, $3, $4 FROM vn_policy WHERE slug = $1 RETURNING version`,
      [slug, title, content, who]
    );
    await c.query('DELETE FROM vn_policy_draft WHERE slug = $1', [slug]);
    return { version: p.version, gaps: [] };
  });
}
export const publicPolicies = async () =>
  (await rows(pool, LATEST)).sort((a, b) => SLUGS.indexOf(a.slug) - SLUGS.indexOf(b.slug));
export const publicPolicy = async slug =>
  SLUGS.includes(slug)
    ? one(
        pool,
        'SELECT slug, version, title, body, published_at AS "publishedAt" FROM vn_policy WHERE slug = $1 ORDER BY version DESC LIMIT 1',
        [slug]
      )
    : null;
/** Buyers can only agree to texts that exist. Null until both are published. */
export async function termsVersion() {
  const v = Object.fromEntries(
    (
      await rows(
        pool,
        `SELECT slug, max(version) v FROM vn_policy WHERE slug IN ('dieu-khoan','bao-mat') GROUP BY slug`
      )
    ).map(r => [r.slug, r.v])
  );
  return v['dieu-khoan'] && v['bao-mat'] ? `dieu-khoan:${v['dieu-khoan']},bao-mat:${v['bao-mat']}` : null;
}
