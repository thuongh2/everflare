import { addDays, addMonths, fail, one, pool, rows, text, uuid } from '../../lib/core.js';
import { listPolicies } from './policies.js';
import { SOON } from './requests.js';
import { missing, receivers, shop } from './shop.js';

const vnYear = now => new Date(+now + 7 * 3600e3).getUTCFullYear();
/** The first yearly report under the new law is for 2026, due in February 2027. */
/** What must be declared or published. `check` answers from the store itself; the rest is ticked by the owner. */
const DUTIES = {
  owner: {
    title: 'Công khai thông tin chủ quản',
    law: 'Luật Thương mại điện tử 122/2025, Điều 11; Nghị định 248/2026, Điều 4',
    how: 'Điền ở Cài đặt, Pháp lý. Thông tin hiện ở chân mọi trang.',
    check: () => {
      const m = missing();
      return { ok: !m.length, says: m.length ? `Còn thiếu: ${m.join(', ')}` : 'Đủ thông tin' };
    }
  },
  policies: {
    title: 'Công bố các chính sách',
    law: 'Luật Thương mại điện tử 122/2025, Điều 11; Nghị định 248/2026, Điều 5 đến 14',
    how: 'Soạn và công bố ở Cài đặt, Pháp lý. Khi có Điều khoản và Chính sách bảo mật, trang đăng ký và đặt hàng mới hỏi khách đồng ý.',
    check: async () => {
      const left = (await listPolicies()).filter(p => !p.version);
      return {
        ok: !left.length,
        says: left.length ? `Chưa công bố: ${left.map(p => p.title).join(', ')}` : 'Đã công bố đủ'
      };
    }
  },
  moit: {
    title: 'Thông báo website với cơ quan quản lý thương mại điện tử',
    law: 'Luật Thương mại điện tử 122/2025, Điều 14; Nghị định 248/2026, Điều 23, 24',
    how: 'Nộp tờ khai Mẫu 01 qua online.gov.vn trước khi bán. Website đã được xác nhận trước 1/7/2026 dùng tiếp đến hết 30/6/2027. Được xác nhận rồi thì dán đường dẫn vào Cài đặt, Pháp lý.',
    check: () => ({
      ok: Boolean(shop().moitUrl),
      says: shop().moitUrl ? 'Đã có đường dẫn xác nhận' : 'Chưa có đường dẫn xác nhận'
    })
  },
  report: {
    title: 'Báo cáo thương mại điện tử hằng năm',
    law: 'Nghị định 248/2026, Điều 22',
    how: 'Nộp trực tuyến trước ngày 15/02 mỗi năm. Đánh dấu xong sau mỗi lần nộp.',
    yearly: true,
    due: async now => {
      const f = await firstData();
      return new Date(Date.UTC(Math.max(2027, vnYear(now), f ? vnYear(f) + 1 : 0), 1, 14, 16, 59));
    }
  },
  dpia: {
    title: 'Hồ sơ đánh giá tác động xử lý dữ liệu cá nhân',
    law: 'Luật Bảo vệ dữ liệu cá nhân 91/2025, Điều 21; Nghị định 356/2025, Điều 19',
    how: 'Gửi cơ quan chuyên trách (Bộ Công an) trong 60 ngày từ lần xử lý đầu tiên, cập nhật 6 tháng một lần khi có thay đổi. Doanh nghiệp nhỏ, khởi nghiệp được chọn chưa làm trong 5 năm; hộ kinh doanh, doanh nghiệp siêu nhỏ được miễn, trừ khi xử lý dữ liệu nhạy cảm, kinh doanh dịch vụ xử lý dữ liệu hoặc có từ 100.000 người. Tải bản kê để lấy số liệu điền mẫu.',
    due: async () => {
      const f = await firstData();
      return f && addDays(f, 60);
    }
  },
  abroad: {
    title: 'Hồ sơ đánh giá tác động chuyển dữ liệu ra nước ngoài',
    law: 'Nghị định 356/2025, Điều 18',
    how: 'Nộp trong 60 ngày từ lần chuyển đầu tiên. Hỏi người phụ trách dữ liệu hoặc luật sư xem trường hợp của bạn có được miễn không.',
    check: () => {
      const out = receivers().filter(r => r.abroad);
      return out.length
        ? { says: `Đang bật: ${out.map(r => r.name).join(', ')}` }
        : { ok: true, says: 'Không thấy bên nhận nào ở nước ngoài trong cài đặt hiện tại' };
    }
  },
  dpo: {
    title: 'Chỉ định người phụ trách bảo vệ dữ liệu',
    law: 'Luật Bảo vệ dữ liệu cá nhân 91/2025, Điều 33; Nghị định 356/2025, Điều 13',
    how: 'Bằng văn bản. Người nội bộ cần bằng cao đẳng trở lên, 2 năm kinh nghiệm liên quan và đã được đào tạo, hoặc thuê dịch vụ. Miễn và hoãn giống hồ sơ đánh giá tác động.',
    check: () => ({ says: shop().dpoName ? `Đang ghi: ${shop().dpoName}` : 'Chưa ghi tên ở Cài đặt, Pháp lý' })
  },
  place: {
    title: 'Lưu dữ liệu người dùng tại Việt Nam',
    law: 'Luật An ninh mạng 116/2025, Điều 25; Nghị định 333/2026, Điều 19, 20',
    how: 'Thuê máy chủ và nơi sao lưu đặt tại Việt Nam, giữ hợp đồng làm bằng chứng.',
    check: () => ({
      says: shop().dataPlace ? `Đang ghi: ${shop().dataPlace}` : 'Chưa ghi nơi đặt máy chủ ở Cài đặt, Pháp lý'
    })
  },
  https: {
    title: 'Kết nối mã hóa (HTTPS)',
    law: 'Nghị định 356/2025, Điều 12',
    how: 'Đặt EVERSHOP_HOME_URL là địa chỉ https:// và cài chứng chỉ cho tên miền.',
    check: () => {
      const ok = shop().url.startsWith('https://');
      return { ok, says: ok ? 'Đang dùng https' : `Đang là ${shop().url}` };
    }
  },
  logs: {
    title: 'Nhật ký đăng nhập từ 12 tháng',
    law: 'Nghị định 333/2026, Điều 16, 20',
    how: 'Ghi tự động: tài khoản, giờ, IP, cổng nguồn. Không sửa, không xóa được trước hạn. Cơ quan có thẩm quyền yêu cầu thì cung cấp trong 24 giờ, khẩn cấp là 3 giờ.',
    check: async () => {
      const f = (await one(pool, 'SELECT min(at) at FROM vn_login_log')).at;
      return {
        ok: true,
        says: f
          ? `Đang ghi từ ${f.toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`
          : 'Đang ghi, chưa có lượt nào'
      };
    }
  },
  ai: {
    title: 'Phân loại rủi ro hệ thống AI',
    law: 'Luật Trí tuệ nhân tạo 134/2025',
    how: 'Cửa sổ chat đã nói rõ khách đang nói chuyện với AI. Bạn cần tự phân loại rủi ro và lưu lại kết quả. Hỏi luật sư xem có phải thông báo hay không và nộp ở đâu.',
    check: () =>
      receivers().some(r => r.why === 'trợ lý AI')
        ? { says: 'Trợ lý AI đang được cài' }
        : { ok: true, says: 'Chưa cài trợ lý AI' }
  }
};
const firstData = async () =>
  (await one(pool, `SELECT LEAST((SELECT min(created_at) FROM customer), (SELECT min(created_at) FROM "order")) AS at`))
    .at;

export async function listDuties(now = new Date()) {
  const saved = Object.fromEntries(
    (await rows(pool, `SELECT duty, status, to_char(done_on, 'YYYY-MM-DD') AS "doneOn", note FROM vn_duty`)).map(d => [
      d.duty,
      d
    ])
  );
  return Promise.all(
    Object.entries(DUTIES).map(async ([id, d]) => {
      const seen = await d.check?.();
      const mine = saved[id];
      let due = await d.due?.(now);
      let status = seen?.ok ? 'done' : seen?.ok === false ? 'todo' : (mine?.status ?? 'todo');
      if (d.yearly && mine?.status === 'done') {
        // Done counts for the report of that year only; then the next one is due.
        if (mine.doneOn >= `${vnYear(due) - 1}-12-01`) due = addMonths(due, 12);
        else status = 'todo';
      }
      return {
        id,
        title: d.title,
        law: d.law,
        how: d.how,
        says: seen?.says ?? null,
        auto: typeof seen?.ok === 'boolean',
        status,
        due: status === 'todo' || d.yearly ? (due ?? null) : null,
        late: status === 'todo' && due ? due < now : false,
        doneOn: mine?.doneOn ?? null,
        note: mine?.note ?? ''
      };
    })
  );
}
export async function saveDuty(id, body, who) {
  if (!Object.hasOwn(DUTIES, id ?? '')) fail(404, 'NOT_FOUND');
  if (!['todo', 'done', 'na'].includes(body.status)) fail(400, 'INVALID_INPUT', 'status is not valid');
  const day = body.doneOn
    ? /^\d{4}-\d{2}-\d{2}$/.test(body.doneOn) && !Number.isNaN(Date.parse(body.doneOn))
      ? body.doneOn
      : fail(400, 'INVALID_INPUT', 'doneOn is not a date')
    : null;
  if (body.status === 'done' && !day) fail(400, 'INVALID_INPUT', 'doneOn is required');
  const note = text(body.note, 'note', 500, { required: false });
  if (body.status === 'na' && !note) fail(400, 'WHY_NEEDED');
  await pool.query(
    `INSERT INTO vn_duty (duty, status, done_on, note, updated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (duty) DO UPDATE SET status = $2, done_on = $3, note = $4, updated_by = $5, updated_at = now()`,
    [id, body.status, day, note, who]
  );
}

/** ---------- Incidents: what happened, and the 72 hours to report it ---------- */
const PARTS = { what: 3000, where: 500, dataTypes: 1000, amount: 300, people: 300, harm: 2000, measures: 3000 };
export async function saveIncident(id, body, who) {
  const title = text(body.title, 'title', 200);
  const found = new Date(body.foundAt);
  if (Number.isNaN(+found) || found > new Date(Date.now() + 6e4)) fail(400, 'BAD_FOUND_AT');
  const data = Object.fromEntries(
    Object.entries(PARTS).map(([k, max]) => [k, text(body.data?.[k], k, max, { required: k === 'what' })])
  );
  if (!id)
    return await one(
      pool,
      'INSERT INTO vn_incident (title, found_at, data, created_by) VALUES ($1,$2,$3,$4) RETURNING uuid AS id',
      [title, found, JSON.stringify(data), who]
    );
  const r = await one(
    pool,
    'UPDATE vn_incident SET title = $2, found_at = $3, data = $4 WHERE uuid = $1 AND closed_at IS NULL RETURNING uuid AS id',
    [uuid(id), title, found, JSON.stringify(data)]
  );
  return r ?? fail(409, 'ALREADY_PROCESSED');
}
/** `step`: reported to the authority, told the people, closed. A closed case cannot be changed. */
export async function stepIncident(id, body) {
  const i = await one(pool, 'SELECT * FROM vn_incident WHERE uuid = $1', [uuid(id)]);
  if (!i) fail(404, 'NOT_FOUND');
  if (i.closed_at) fail(409, 'ALREADY_PROCESSED');
  if (body.step === 'reported')
    await pool.query(
      'UPDATE vn_incident SET reported_at = COALESCE(reported_at, now()), report_ref = $2 WHERE incident_id = $1',
      [i.incident_id, text(body.ref, 'ref', 200)]
    );
  else if (body.step === 'told')
    await pool.query('UPDATE vn_incident SET told_at = COALESCE(told_at, now()) WHERE incident_id = $1', [
      i.incident_id
    ]);
  else if (body.step === 'closed')
    await pool.query('UPDATE vn_incident SET closed_at = now() WHERE incident_id = $1', [i.incident_id]);
  else fail(400, 'INVALID_INPUT', 'step is not valid');
}
export const listIncidents = () =>
  rows(
    pool,
    `SELECT uuid AS id, title, found_at AS "foundAt", found_at + interval '72 hours' AS due, data, reported_at AS "reportedAt", report_ref AS "ref", told_at AS "toldAt", closed_at AS "closedAt", reported_at IS NULL AND closed_at IS NULL AND now() > found_at + interval '72 hours' AS late FROM vn_incident ORDER BY incident_id DESC LIMIT 200`
  );

/** ---------- Papers to print or copy into the official forms ---------- */
const esc = v =>
  String(v ?? '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
    .replace(/\n/g, '<br>');
const when = d =>
  d
    ? new Date(d).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      })
    : '';
const table = list =>
  `<table>${list.map((r, i) => `<tr>${r.map(c => (i === 0 && list.head ? `<th>${esc(c)}</th>` : `<td>${esc(c) || '<i>chưa điền</i>'}</td>`)).join('')}</tr>`).join('')}</table>`;
const withHead = list => Object.assign(list, { head: true });
const paper = (title, body) =>
  `<!doctype html><html lang="vi"><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:12pt/1.5 "Times New Roman",serif;max-width:180mm;margin:20mm auto;padding:0 5mm;color:#000}h1{font-size:16pt;text-align:center}h2{font-size:13pt;margin:18pt 0 6pt}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:5pt;text-align:left;vertical-align:top}td:first-child{width:32%}@page{margin:18mm}@media print{body{margin:0;max-width:none}}</style><h1>${esc(title)}</h1>${body}</html>`;
const ownerRows = s => [
  ['Tên', s.name],
  ['Người đại diện', s.rep],
  ['Số đăng ký kinh doanh', [s.regNo, s.regDate, s.regPlace].filter(Boolean).join(', ')],
  ['Mã số thuế', s.tax],
  ['Địa chỉ', s.address],
  ['Điện thoại, email', [s.phone, s.email].filter(Boolean).join(', ')],
  ['Website', s.url],
  ['Phụ trách bảo vệ dữ liệu', [s.dpoName, s.dpoContact].filter(Boolean).join(', ')]
];

export async function dossier() {
  const s = shop();
  const n = await one(
    pool,
    `SELECT (SELECT count(*)::int FROM customer) customers, (SELECT count(DISTINCT lower(customer_email))::int FROM "order") buyers, (SELECT count(*)::int FROM "order") orders, (SELECT count(*)::int FROM vn_consent) consents`
  );
  const first = await firstData();
  const out = receivers();
  return {
    name: 'ban-ke-xu-ly-du-lieu-ca-nhan.html',
    html: paper(
      'Bản kê hoạt động xử lý dữ liệu cá nhân',
      `<p>Lập lúc ${when(new Date())} từ cài đặt và dữ liệu của cửa hàng. Đây là số liệu để điền Mẫu 02 và Mẫu 10 (đánh giá tác động), Mẫu 01 và Mẫu 09 (chuyển ra nước ngoài) của Nghị định 356/2025/NĐ-CP, không thay cho mẫu chính thức.</p>
<h2>1. Bên kiểm soát dữ liệu</h2>${table(ownerRows(s))}
<h2>2. Quy mô</h2>${table([
        ['Bắt đầu xử lý', first ? when(first) : 'Chưa có dữ liệu'],
        ['Tài khoản khách', String(n.customers)],
        ['Người mua khác nhau (theo email)', String(n.buyers)],
        ['Đơn hàng', String(n.orders)],
        ['Lượt ghi nhận đồng ý', String(n.consents)]
      ])}
<h2>3. Dữ liệu, mục đích, căn cứ, thời gian lưu</h2>${table(
        withHead([
          ['Dữ liệu', 'Mục đích', 'Căn cứ', 'Thời gian lưu'],
          [
            'Tên, email, điện thoại, địa chỉ, đơn hàng',
            'Bán hàng, giao hàng, hóa đơn, hỗ trợ',
            'Thực hiện thỏa thuận với khách',
            `${s.orderYears} năm với đơn hàng; tài khoản đến khi khách yêu cầu xóa`
          ],
          [
            'IP, cổng, thiết bị, giờ đăng nhập',
            'Bảo mật, nhật ký hệ thống',
            'Pháp luật an ninh mạng',
            `${s.logMonths} tháng`
          ],
          ['Email nhận quảng cáo', 'Gửi quảng cáo', 'Đồng ý riêng', 'Đến khi rút đồng ý'],
          ['Trang đã xem', 'Thống kê truy cập', 'Đồng ý riêng', 'Theo cài đặt Google Analytics'],
          ['Nội dung chat với AI', 'Trả lời khách', 'Khách chủ động gửi', '30 ngày'],
          ['Yêu cầu, khiếu nại', 'Giải quyết yêu cầu', 'Nghĩa vụ theo luật', 'Chưa đặt hạn xóa']
        ])
      )}
<h2>4. Bên nhận dữ liệu</h2>${table(withHead([['Bên nhận', 'Dữ liệu', 'Mục đích', 'Nơi xử lý'], ...out.map(r => [r.name, r.gets, r.why, r.abroad ?? 'Việt Nam'])]))}
<h2>5. Nơi lưu trữ và biện pháp bảo vệ</h2>${table([
        ['Nơi đặt máy chủ', s.dataPlace],
        ['Kết nối mã hóa', s.url.startsWith('https://') ? 'Có' : 'Chưa, đang dùng http'],
        ['Phân quyền nhân viên', 'Theo vai trò, thu hồi có hiệu lực ngay'],
        ['Nhật ký', 'Đăng nhập và thay đổi của quản trị viên, không sửa được'],
        ['Giới hạn dò mật khẩu', '8 lần trong 15 phút từ một IP'],
        ['Mã hóa ổ đĩa, sao lưu', '']
      ])}
<h2>6. Quyền của chủ thể dữ liệu</h2><p>Khách tự xem, tải, rút đồng ý, yêu cầu xóa trong tài khoản hoặc gửi yêu cầu tại ${esc(s.url)}/yeu-cau. Hệ thống tính hạn 2 ngày làm việc để phản hồi và 10, 15, 20 ngày để thực hiện.</p>`
    )
  };
}
export async function incidentPaper(id) {
  const i = await one(pool, 'SELECT * FROM vn_incident WHERE uuid = $1', [uuid(id)]);
  if (!i) fail(404, 'NOT_FOUND');
  const s = shop();
  const d = i.data;
  return {
    name: 'bien-ban-vi-pham-du-lieu.html',
    html: paper(
      'Biên bản và nội dung thông báo vi phạm bảo vệ dữ liệu cá nhân',
      `<p>Nội dung theo Điều 28 Nghị định 356/2025/NĐ-CP. Chép sang Mẫu số 08 khi gửi cơ quan chuyên trách.</p>
<h2>1. Đơn vị thông báo</h2>${table(ownerRows(s))}
<h2>2. Vi phạm</h2>${table([
        ['Tên sự việc', i.title],
        ['Phát hiện lúc', when(i.found_at)],
        ['Hạn thông báo (72 giờ)', when(new Date(+i.found_at + 72 * 36e5))],
        ['Diễn biến, hành vi', d.what],
        ['Nơi xảy ra', d.where],
        ['Loại dữ liệu', d.dataTypes],
        ['Số lượng dữ liệu', d.amount],
        ['Người bị ảnh hưởng', d.people]
      ])}
<h2>3. Hậu quả có thể xảy ra</h2><p>${esc(d.harm) || '<i>chưa điền</i>'}</p><h2>4. Biện pháp đã và sẽ làm</h2><p>${esc(d.measures) || '<i>chưa điền</i>'}</p>
<h2>5. Đã thông báo</h2>${table([
        ['Cơ quan chuyên trách', i.reported_at ? `${when(i.reported_at)}, ${i.report_ref}` : 'Chưa'],
        ['Người bị ảnh hưởng', i.told_at ? when(i.told_at) : 'Chưa']
      ])}
<p style="margin-top:30pt;text-align:right">Người lập biên bản<br><br><br>(ký, ghi rõ họ tên)</p>`
    )
  };
}
/** Cron, hourly: one reminder a day at most for each thing that runs out of time. */
export async function remind() {
  const q = await rows(
    pool,
    `UPDATE vn_request SET reminded_at = now() WHERE ${SOON} AND (reminded_at IS NULL OR reminded_at < now() - interval '23 hours') RETURNING request_id`
  );
  const i = await rows(
    pool,
    `UPDATE vn_incident SET reminded_at = now() WHERE reported_at IS NULL AND closed_at IS NULL AND (reminded_at IS NULL OR reminded_at < now() - interval '12 hours') RETURNING incident_id`
  );
  if (q.length + i.length) await pool.query(`SELECT notify_add('legal_deadline', 0)`);
  return q.length + i.length;
}
