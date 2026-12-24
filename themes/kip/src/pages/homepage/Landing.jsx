import React from 'react';
import Board from '../../../../../extensions/kip-demo/dist/ui/Board.js';
import { sheet, vnd, warnings } from '../../../../../extensions/kip-demo/dist/ui/plan.js';
import { money, useLoad } from '../../../../../extensions/vn-saas/dist/ui/kit.js';

const TEAM = [
  ['hanh', 'Hạnh', 28000],
  ['tu', 'Tú', 26000],
  ['ngan', 'Ngân', 26000],
  ['bao', 'Bảo', 25000],
  ['khoa', 'Khoa', 25000],
  ['my', 'My', 27000]
].map(([id, name, wage]) => ({ id, name, wage }));
const WEEK = {
  '0-s': ['hanh', 'bao'],
  '0-t': ['ngan'],
  '0-c': ['tu', 'khoa'],
  '1-s': ['hanh', 'my'],
  '1-t': ['bao'],
  '1-c': ['ngan', 'khoa'],
  '2-s': ['hanh', 'bao'],
  '2-t': ['my'],
  '2-c': ['tu', 'ngan'],
  '3-s': ['hanh', 'my'],
  '3-t': ['bao', 'ngan'],
  '3-c': ['tu', 'khoa'],
  '4-s': ['my', 'bao'],
  '4-t': ['hanh', 'ngan'],
  '4-c': ['tu', 'khoa'],
  '5-s': ['hanh', 'my'],
  '5-t': ['bao', 'ngan'],
  '5-c': ['tu', 'khoa']
};
const JOBS = [
  {
    when: 'Chiều chủ nhật',
    title: 'Xếp ca tuần tới',
    body: 'Chép bảng tuần trước rồi sửa vài chỗ. Chọn tên, bấm vào ca là xong.'
  },
  {
    when: 'Giữa tuần',
    title: 'Có người xin nghỉ',
    body: 'Đổi tên trong ca, bảng tự lưu. Ai có tài khoản trong đội đều mở xem được ngay trên điện thoại.'
  },
  {
    when: 'Tối chủ nhật',
    title: 'Chốt giờ công',
    body: 'Giờ và lương của từng người cộng sẵn theo bảng ca. Tải về Excel để trả lương.'
  }
];
const ASKED = [
  [
    'Hết 14 ngày dùng thử thì sao?',
    'Bạn nhận hóa đơn cho kỳ đầu. Chưa trả trong 7 ngày sau hạn thì bảng ca tạm khóa, dữ liệu vẫn còn. Trả sớm thì ngày dùng thử còn lại vẫn được cộng vào. Không cần thẻ để dùng thử.'
  ],
  [
    'Đổi gói giữa chừng được không?',
    'Được. Lên gói cao hơn thì dùng ngay sau khi trả phần chênh lệch. Xuống gói thấp hơn thì áp dụng từ kỳ sau.'
  ],
  [
    'Xuống gói thấp hơn, nhân viên dư có bị xóa không?',
    'Không. Mọi người vẫn nằm trong danh sách, bạn chỉ không thêm được người mới cho tới khi vừa gói.'
  ],
  [
    'Nhân viên có xem được lương của nhau không?',
    'Không. Tài khoản nhân viên chỉ thấy bảng ca. Giờ công và lương dành cho chủ quán và quản lý.'
  ],
  [
    'Có xuất hóa đơn không?',
    'Có. Điền mã số thuế ở trang đội của bạn, hóa đơn điện tử được lập sau mỗi lần thanh toán.'
  ]
];
const price = p => (p.price ? `${money(p.price)}` : 'Miễn phí');
const has = f =>
  !f ? 'Không' : f.type === 'boolean' ? 'Có' : f.limit === null ? 'Không giới hạn' : f.limit.toLocaleString('vi-VN');

function Prices() {
  const plans = useLoad('/saas/plans');
  const [yearly, setYearly] = React.useState(false);
  const shown = plans.data?.filter(p => !p.price || (p.interval === 'year') === yearly) ?? [];
  const rows = [];
  for (const p of shown) for (const f of p.features) if (!rows.some(r => r.key === f.key)) rows.push(f);
  return (
    <section className="kp-prices" id="gia">
      <div className="kp-in">
        <div className="kp-split">
          <h2>Trả theo số người và số quán</h2>
          <div className="kp-switch" role="group" aria-label="Kỳ thanh toán">
            <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>
              Theo tháng
            </button>
            <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>
              Theo năm
            </button>
          </div>
        </div>
        {plans.error && <p role="alert">{plans.error.message}</p>}
        <div className="kp-table" tabIndex={0} role="region" aria-label="So sánh các gói">
          <table>
            <thead>
              <tr>
                <td />
                {shown.map(p => (
                  <th key={p.code} scope="col">
                    {p.name.replace(' (năm)', '')}
                    <strong>{price(p)}</strong>
                    <small>{p.price ? (p.interval === 'year' ? 'mỗi năm' : 'mỗi tháng') : 'không cần thẻ'}</small>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key}>
                  <th scope="row">{r.label ?? r.key}</th>
                  {shown.map(p => (
                    <td key={p.code}>{has(p.features.find(f => f.key === r.key))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                {shown.map(p => (
                  <td key={p.code}>
                    <a className={p.trialDays ? 'kp-button' : 'kp-button is-plain'} href={`/pricing?plan=${p.code}`}>
                      {p.trialDays ? `Dùng thử ${p.trialDays} ngày` : 'Chọn gói này'}
                    </a>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}

export default function Landing() {
  const [cells, setCells] = React.useState(WEEK);
  const total = sheet(TEAM, cells),
    warn = warnings(TEAM, cells);
  return (
    <div className="kp">
      <section className="kp-hero">
        <div className="kp-in">
          <div className="kp-lead">
            <h1>Xếp ca cả tuần, xong trước giờ mở cửa</h1>
            <div>
              <p>
                Kíp là bảng ca cho quán ăn và quán cà phê: xếp người vào ca, thấy ngay ai quá giờ, tuần này trả bao
                nhiêu lương.
              </p>
              <p className="kp-go">
                <a className="kp-button" href="/pricing?plan=mot-quan">
                  Dùng thử 14 ngày
                </a>
                <a href="#gia">Xem bảng giá</a>
              </p>
            </div>
          </div>
          <div className="kp-try">
            <p className="kp-hint">Bảng này bấm được. Chọn một cái tên rồi bấm vào ô trống ngày chủ nhật.</p>
            <Board staff={TEAM} cells={cells} onChange={setCells} first="my" />
            <dl>
              <div>
                <dt>Giờ công cả quán</dt>
                <dd>{total.reduce((n, p) => n + p.hours, 0)} giờ</dd>
              </div>
              <div>
                <dt>Lương tạm tính</dt>
                <dd>{vnd(total.reduce((n, p) => n + p.pay, 0))}</dd>
              </div>
              <div className="is-wide">
                <dt>Cần để ý</dt>
                <dd aria-live="polite">
                  {warn[0] ?? 'Ca nào cũng có người, không ai bị quá giờ'}
                  {warn.length > 1 && <small> và {warn.length - 1} điều nữa</small>}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </section>
      <section className="kp-week" id="mot-tuan">
        <div className="kp-in">
          <h2>Một tuần của quán</h2>
          <ol>
            {JOBS.map(j => (
              <li key={j.title}>
                <span>{j.when}</span>
                <h3>{j.title}</h3>
                <p>{j.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>
      <Prices />
      <section className="kp-asked">
        <div className="kp-in">
          <h2>Hỏi trước khi dùng</h2>
          <div>
            {ASKED.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <section className="kp-end">
        <div className="kp-in">
          <h2>Tuần sau khỏi xếp ca trên giấy</h2>
          <a className="kp-button" href="/pricing?plan=mot-quan">
            Dùng thử 14 ngày
          </a>
        </div>
      </section>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 1 };
