import React from 'react';
import {
  brand,
  describe,
  domains,
  domainSku,
  due,
  faq,
  parts,
  presets,
  products,
  sku,
  SSD_PART,
  steps,
  systems,
  unit,
  YEAR_OFF
} from '../../../ui/cloudDemo.js';
import './cloud.css';

const vnd = n => `${Math.round(n).toLocaleString('vi-VN')} ₫`;
const monthly = (price, year) => due(price, year) / (year ? 12 : 1);
const names = { cpu: 'CPU', ram: 'RAM', ssd: 'Ổ SSD' };
const units = { cpu: 'nhân', ram: 'GB', ssd: 'GB' };

const Logo = () => (
  <a className="cl-logo" href="/cloud">
    <svg viewBox="0 0 34 26" width="34" height="26" aria-hidden="true">
      <path d="M10 20h15a6 6 0 0 0 1-11.9A8.5 8.5 0 0 0 9.5 7.5 6.4 6.4 0 0 0 10 20z" fill="currentColor" />
      <path d="M3 25h28" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="5 4" />
    </svg>
    {brand.name}
  </a>
);

/** The picture: an open server whose parts fill up with the chosen size. */
function Machine({ cpu, ram, ssd }) {
  const at = (key, value) => steps[key].indexOf(value) + 1;
  return (
    <svg
      className="cl-machine"
      viewBox="0 0 640 400"
      role="img"
      aria-label={`Máy chủ có ${cpu} nhân CPU, ${ram} GB RAM, ${ssd} GB SSD`}
    >
      <path d="M70 30h500l50 290H20z" className="case" />
      <path d="M20 320h600v50a10 10 0 0 1-10 10H30a10 10 0 0 1-10-10z" className="front" />
      <path d="M86 46h468l43 258H43z" className="board" />
      <g>
        {Array.from({ length: 16 }, (_, i) => (
          <rect
            key={i}
            x={112 + (i % 4) * 34}
            y={76 + Math.floor(i / 4) * 34}
            width="28"
            height="28"
            rx="3"
            className={i < cpu ? 'cell on' : 'cell'}
          />
        ))}
      </g>
      <rect x="102" y="66" width="150" height="150" rx="8" className="frame" />
      <g>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} className={i < at('ram', ram) ? 'stick on' : 'stick'}>
            <rect x={286 + i * 32} y="66" width="20" height="150" rx="3" />
            <path
              d={`M${290 + i * 32} 88h12M${290 + i * 32} 112h12M${290 + i * 32} 136h12M${290 + i * 32} 160h12M${290 + i * 32} 184h12`}
            />
          </g>
        ))}
      </g>
      <g className="fans">
        {[0, 1, 2, 3, 4].map(i => (
          <g key={i} transform={`translate(${112 + i * 104} 262)`}>
            <circle r="28" />
            <path d="M0-20C10-14 10-6 0 0M20 0C14 10 6 10 0 0M0 20C-10 14-10 6 0 0M-20 0C-14-10-6-10 0 0" />
          </g>
        ))}
      </g>
      <g>
        {Array.from({ length: 8 }, (_, i) => (
          <g key={i} className={i < at('ssd', ssd) ? 'bay on' : 'bay'}>
            <rect x={42 + i * 64} y="333" width="54" height="34" rx="4" />
            <circle cx={86 + i * 64} cy="350" r="4" />
          </g>
        ))}
      </g>
      <circle cx="586" cy="350" r="8" className="power" />
    </svg>
  );
}

const Term = ({ year, setYear }) => (
  <div className="cl-term" role="group" aria-label="Kỳ thanh toán">
    {[
      [false, 'Theo tháng'],
      [true, `Theo năm, giảm ${YEAR_OFF * 100}%`]
    ].map(([v, label]) => (
      <button key={label} type="button" aria-pressed={year === v} onClick={() => setYear(v)}>
        {label}
      </button>
    ))}
  </div>
);

async function post(path, body) {
  const response = await fetch(`/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const out = await response.json();
  if (!response.ok) throw new Error(out.error?.message);
  return out.data;
}

/** Puts the choice in the shop's own cart. What the cart cannot hold (system, name) goes in the order note, which staff see on the order. */
function Order({ item, cart, setCart, close }) {
  const [extra, setExtra] = React.useState(item.kind === 'server' ? systems[0] : (item.label ?? ''));
  const [state, setState] = React.useState('idle');
  const [error, setError] = React.useState('');
  // What is already in the cart, so a second click or a retry never adds it twice.
  const progress = React.useRef({ busy: false, next: 0, added: null });
  const put = async pay => {
    const p = progress.current;
    if (p.busy) return;
    if (item.kind === 'domain' && !extra) {
      setError('Nhập tên bạn muốn đăng ký.');
      return;
    }
    p.busy = true;
    setState('busy');
    setError('');
    try {
      for (; p.next < item.lines.length; p.next++)
        p.added = await post('/cart/mine/items', { sku: item.lines[p.next][0], qty: String(item.lines[p.next][1]) });
      const line = {
        server: `${item.name} (${item.detail}), cài ${extra}`,
        domain: `Tên miền: ${extra}${item.end}`,
        plan: `${item.name}${extra ? `, dùng cho ${extra}` : ''}`
      }[item.kind];
      const note = [cart.note, line].filter(Boolean).join('\n');
      // For a cart it has just made, EverShop answers with the id without dashes, which its other addresses refuse.
      const id = p.added.cartId.replace(/-/g, '').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
      await post(`/carts/${id}/shippingNotes`, { note });
      setCart({ count: p.added.count, note });
      if (pay) window.location.href = '/checkout';
      else setState('added');
    } catch {
      p.busy = false;
      setState('idle');
      setError('Chưa thêm xong vào giỏ hàng. Bấm lại để tiếp tục.');
    }
  };
  if (state === 'added')
    return (
      <div>
        <h2 id="cl-dialog-title">Đã thêm vào giỏ hàng</h2>
        <p>{item.name}</p>
        <a className="cl-buy" href="/checkout">
          Thanh toán
        </a>
        <button className="cl-more" type="button" onClick={close}>
          Chọn tiếp
        </button>
      </div>
    );
  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        put(true);
      }}
    >
      <h2 id="cl-dialog-title">
        {item.name}
        {item.kind === 'domain' && ` ${extra || 'tencuaban'}${item.end}`}
      </h2>
      <p>{item.detail}</p>
      {item.kind === 'server' && (
        <label>
          Hệ điều hành
          <select value={extra} onChange={e => setExtra(e.target.value)}>
            {systems.map(s => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      )}
      {item.kind === 'plan' && (
        <label>
          Tên miền của bạn, nếu đã có
          <input
            value={extra}
            maxLength={253}
            autoComplete="off"
            placeholder="congty.vn"
            onChange={e => setExtra(e.target.value.trim())}
          />
        </label>
      )}
      {item.kind === 'domain' && (
        <label>
          Tên muốn đăng ký
          <input value={extra} maxLength={63} autoComplete="off" onChange={e => setExtra(clean(e.target.value))} />
        </label>
      )}
      <p className="cl-price">
        <strong>{vnd(item.due)}</strong> trả lần này cho {item.term}, chưa VAT
      </p>
      {item.kind === 'domain' && <p>Nhân viên kiểm tra tên còn trống hay không rồi báo lại cho bạn.</p>}
      {error && (
        <p className="cl-error" role="alert">
          {error}
        </p>
      )}
      <button className="cl-buy" type="submit" disabled={state === 'busy'}>
        {state === 'busy' ? 'Đang thêm…' : 'Đặt hàng'}
      </button>
      <button className="cl-more" type="button" disabled={state === 'busy'} onClick={() => put(false)}>
        Thêm vào giỏ, chọn tiếp
      </button>
    </form>
  );
}

const clean = value =>
  value
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?/, '')
    .split(/[./]/)[0]
    .replace(/[^\p{L}\d-]/gu, '');

export default function Cloud({ myCart }) {
  const [cart, setCart] = React.useState({ count: myCart?.totalQty ?? 0, note: myCart?.shippingNote ?? '' });
  const [size, setSize] = React.useState({ cpu: 2, ram: 4, ssd: 80 });
  const [year, setYear] = React.useState(false);
  const [tab, setTab] = React.useState('server');
  const [domain, setDomain] = React.useState('');
  const [picked, setPicked] = React.useState(null);
  const dialog = React.useRef(null);
  const tabs = React.useRef({});
  const price = size.cpu * unit.cpu + size.ram * unit.ram + size.ssd * unit.ssd;
  const product = products.find(p => p.id === tab);
  const label = clean(domain);
  const term = year ? '12 tháng' : '1 tháng';
  const choose = item => {
    setPicked({ id: Date.now(), term, ...item });
    dialog.current.showModal();
  };
  const close = () => dialog.current.close();
  const move = e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    const next = products[(products.findIndex(p => p.id === tab) + by + products.length) % products.length].id;
    setTab(next);
    tabs.current[next].focus();
  };
  return (
    <div className="cl">
      <header className="cl-head">
        <div className="cl-in">
          <Logo />
          <nav aria-label="Menu trang cloud">
            <a href="#bang-gia">Bảng giá</a>
            <a href="#ten-mien">Tên miền</a>
            <a href="#chuyen-may">Chuyển máy chủ</a>
            <a href="#hoi-dap">Hỏi đáp</a>
          </nav>
          <a className="cl-tel" href={`tel:${brand.phone.replace(/ /g, '')}`}>
            {brand.phone}
          </a>
          {cart.count > 0 && (
            <a className="cl-cart" href="/cart">
              Giỏ hàng<b>{cart.count}</b>
            </a>
          )}
        </div>
      </header>

      <section className="cl-hero">
        <div className="cl-in">
          <div className="cl-pitch">
            <h1>Máy chủ vừa đủ cho việc của bạn, thấy giá ngay</h1>
            <p>Kéo để chọn CPU, RAM và ổ đĩa. Chạy website, shop online hay phần mềm kế toán, thiếu thì nâng sau.</p>
            <Machine {...size} />
          </div>
          <form
            className="cl-config"
            aria-label="Chọn cấu hình"
            onSubmit={e => {
              e.preventDefault();
              choose({
                kind: 'server',
                name: 'Cloud Server tự chọn',
                detail: `${size.cpu} nhân CPU, ${size.ram} GB RAM, ${size.ssd} GB SSD`,
                due: due(price, year),
                lines: Object.entries(parts).map(([key, [code]]) => [
                  sku(code, year),
                  key === 'ssd' ? size.ssd / SSD_PART : size[key]
                ])
              });
            }}
          >
            <h2>Cấu hình của bạn</h2>
            {Object.keys(steps).map(key => (
              <label key={key}>
                <span>
                  {names[key]}
                  <output>
                    {size[key]} {units[key]}
                  </output>
                </span>
                <input
                  type="range"
                  min="0"
                  max={steps[key].length - 1}
                  value={steps[key].indexOf(size[key])}
                  aria-valuetext={`${size[key]} ${units[key]}`}
                  style={{ '--at': `${(steps[key].indexOf(size[key]) / (steps[key].length - 1)) * 100}%` }}
                  onChange={e => {
                    const v = steps[key][e.target.value];
                    setSize(s => ({ ...s, [key]: v }));
                  }}
                />
              </label>
            ))}
            <Term {...{ year, setYear }} />
            <p className="cl-price" aria-live="polite">
              <strong>{vnd(monthly(price, year))}</strong> mỗi tháng, chưa VAT
            </p>
            <button className="cl-buy" type="submit">
              Thuê máy chủ này
            </button>
          </form>
        </div>
      </section>

      <section className="cl-uses">
        <div className="cl-in">
          <h2>Chưa biết chọn bao nhiêu? Bắt đầu từ việc bạn cần làm</h2>
          <ul>
            {presets.map(({ name, about, ...s }) => {
              const on = Object.keys(s).every(k => s[k] === size[k]);
              return (
                <li key={name}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setSize(s);
                      document.querySelector('.cl-hero').scrollIntoView({
                        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
                      });
                    }}
                  >
                    <strong>{name}</strong>
                    <span>{about}</span>
                    <b>
                      {s.cpu} nhân, {s.ram} GB RAM, {s.ssd} GB SSD
                    </b>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="cl-plans" id="bang-gia">
        <div className="cl-in">
          <div className="cl-row">
            <h2>Bảng giá</h2>
            <Term {...{ year, setYear }} />
          </div>
          <div className="cl-tabs" role="tablist" aria-label="Sản phẩm" onKeyDown={move}>
            {products.map(p => (
              <button
                key={p.id}
                ref={el => {
                  tabs.current[p.id] = el;
                }}
                type="button"
                role="tab"
                id={`cl-tab-${p.id}`}
                aria-controls="cl-panel"
                aria-selected={tab === p.id}
                tabIndex={tab === p.id ? 0 : -1}
                onClick={() => setTab(p.id)}
              >
                {p.name}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="cl-panel" aria-labelledby={`cl-tab-${tab}`}>
            <p className="cl-lead">{product.lead}</p>
            <table>
              <thead>
                <tr>
                  <th scope="col">Gói</th>
                  {product.cols.map(c => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                  <th scope="col">Mỗi tháng</th>
                  <th>
                    <span className="sr-only">Chọn</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {product.plans.map(p => (
                  <tr key={p.name}>
                    <th scope="row">{p.name}</th>
                    {p.spec.map((s, i) => (
                      <td key={product.cols[i]} data-l={product.cols[i]}>
                        {s}
                      </td>
                    ))}
                    <td className="cl-num" data-l="Mỗi tháng">
                      {vnd(monthly(p.price, year))}
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`Chọn ${p.name}`}
                        onClick={() =>
                          choose({
                            kind: tab === 'server' ? 'server' : 'plan',
                            name: tab === 'server' ? `Cloud Server ${p.name}` : p.name,
                            detail: describe(product, p),
                            due: due(p.price, year),
                            lines: [[sku(p.name, year), 1]]
                          })
                        }
                      >
                        Chọn gói
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="cl-domain" id="ten-mien">
        <div className="cl-in">
          <div>
            <h2>Đặt tên cho website</h2>
            <label htmlFor="cl-domain">Tên bạn muốn dùng</label>
            <input
              id="cl-domain"
              value={domain}
              maxLength={63}
              autoComplete="off"
              placeholder="tiemgiaycuaban"
              onChange={e => setDomain(e.target.value)}
            />
            <p>Giá là phí năm đầu.</p>
          </div>
          <ul>
            {domains.map(([end, amount]) => (
              <li key={end}>
                <button
                  type="button"
                  onClick={() =>
                    choose({
                      kind: 'domain',
                      name: 'Tên miền',
                      detail: 'Đăng ký 1 năm',
                      end,
                      label,
                      due: amount,
                      term: '1 năm',
                      lines: [[domainSku(end), 1]]
                    })
                  }
                >
                  <span>
                    {label || 'tencuaban'}
                    <strong>{end}</strong>
                  </span>
                  <b>{vnd(amount)}</b>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="cl-move" id="chuyen-may">
        <div className="cl-in">
          <div>
            <h2>Chuyển từ nơi khác sang mà website không phải nghỉ</h2>
            <p>Máy cũ vẫn chạy cho đến khi bạn kiểm tra xong máy mới.</p>
          </div>
          <ol>
            <li>
              <strong>Bạn gửi thông tin máy cũ</strong>Loại website, dung lượng và cách truy cập.
            </li>
            <li>
              <strong>Chúng tôi sao chép sang máy mới</strong>Mã nguồn, cơ sở dữ liệu và email.
            </li>
            <li>
              <strong>Bạn xem thử trên địa chỉ tạm</strong>Đăng nhập, đặt thử một đơn, gửi thử một email.
            </li>
            <li>
              <strong>Trỏ tên miền</strong>Khách bắt đầu vào máy mới. Máy cũ được giữ thêm để phòng khi cần.
            </li>
          </ol>
        </div>
      </section>

      <section className="cl-faq" id="hoi-dap">
        <div className="cl-in">
          <h2>Hỏi trước khi thuê</h2>
          <div>
            {faq.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="cl-foot">
        <div className="cl-in">
          <div>
            <Logo />
            <p>
              Cần người tư vấn cấu hình? Gọi <a href={`tel:${brand.phone.replace(/ /g, '')}`}>{brand.phone}</a> hoặc
              viết cho <a href={`mailto:${brand.email}`}>{brand.email}</a>.
            </p>
          </div>
          <a className="cl-buy" href="#bang-gia">
            Xem bảng giá
          </a>
          <small>Trang demo. Tên thương hiệu, giá, dịch vụ và thông tin liên hệ là dữ liệu mẫu.</small>
        </div>
      </footer>

      <dialog
        ref={dialog}
        className="cl-dialog"
        aria-labelledby="cl-dialog-title"
        onClick={e => {
          if (e.target === dialog.current) close();
        }}
      >
        {picked && <Order key={picked.id} item={picked} {...{ cart, setCart, close }} />}
      </dialog>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
export const query = `query Query { myCart { totalQty shippingNote } }`;
