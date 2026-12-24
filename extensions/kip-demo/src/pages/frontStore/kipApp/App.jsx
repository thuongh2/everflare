import React from 'react';
import { Action, api, Field, Num, Pick, Text, useLoad } from '../../../../../vn-saas/dist/ui/kit.js';
import Board from '../../../ui/Board.js';
import { dayOf, monday, sheet, vnd, warnings } from '../../../ui/plan.js';
import './app.css';

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => (b % 36).toString(36)).join('');
const remember = id => {
  try {
    window.localStorage.setItem('saas-org', id);
  } catch {
    /* lasts for this page */
  }
};

function Upgrade({ children }) {
  return (
    <p className="kip-note">
      {children} <a href="/account/organization">Đổi gói</a>
    </p>
  );
}

/** One line per person or place. Saved together, so a half-typed list is never stored. */
function Setup({ base, data, reload }) {
  const [staff, setStaff] = React.useState(data.staff);
  const [stores, setStores] = React.useState(data.stores);
  const { limits } = data;
  const full = limits.staff !== null && staff.length >= limits.staff,
    all = limits.stores !== null && stores.length >= limits.stores;
  const change = (list, set) => (i, x) => set(list.map((v, n) => (n === i ? { ...v, ...x } : v)));
  const editStaff = change(staff, setStaff),
    editStore = change(stores, setStores);
  return (
    <form className="kip-setup" onSubmit={e => e.preventDefault()}>
      <section>
        <h2>
          Nhân viên{' '}
          <small>
            {staff.length}
            {limits.staff !== null && ` / ${limits.staff}`}
          </small>
        </h2>
        <ul>
          {staff.map((p, i) => (
            <li key={p.id}>
              <Field label="Tên">
                <Text value={p.name} maxLength={60} onChange={name => editStaff(i, { name })} />
              </Field>
              <Field label="Lương mỗi giờ (₫)">
                <Num value={p.wage} step="500" onChange={wage => editStaff(i, { wage })} />
              </Field>
              <button
                type="button"
                onClick={() => setStaff(staff.filter(x => x.id !== p.id))}
                aria-label={`Bỏ ${p.name || 'dòng này'}`}
              >
                Bỏ
              </button>
            </li>
          ))}
        </ul>
        {full ? (
          <Upgrade>Gói này đủ {limits.staff} nhân viên.</Upgrade>
        ) : (
          <button
            type="button"
            className="kip-line"
            onClick={() => setStaff([...staff, { id: newId(), name: '', wage: 25000 }])}
          >
            Thêm nhân viên
          </button>
        )}
      </section>
      <section>
        <h2>
          Quán{' '}
          <small>
            {stores.length}
            {limits.stores !== null && ` / ${limits.stores}`}
          </small>
        </h2>
        <ul>
          {stores.map((s, i) => (
            <li key={s.id}>
              <Field label="Tên quán">
                <Text value={s.name} maxLength={60} onChange={name => editStore(i, { name })} />
              </Field>
              {stores.length > 1 && (
                <button
                  type="button"
                  onClick={() => setStores(stores.filter(x => x.id !== s.id))}
                  aria-label={`Bỏ ${s.name || 'dòng này'}`}
                >
                  Bỏ
                </button>
              )}
            </li>
          ))}
        </ul>
        {all ? (
          <Upgrade>Gói này đủ {limits.stores} quán.</Upgrade>
        ) : (
          <button type="button" className="kip-line" onClick={() => setStores([...stores, { id: newId(), name: '' }])}>
            Thêm quán
          </button>
        )}
      </section>
      <Action
        variant="default"
        size="default"
        done="Đã lưu danh sách"
        run={async () => {
          await api('PUT', `${base}/setup`, { staff: staff.map(p => ({ ...p, wage: Number(p.wage) || 0 })), stores });
          await reload();
        }}
      >
        Lưu danh sách
      </Action>
    </form>
  );
}

function Planner({ org }) {
  const base = `/kip/${org.id}`,
    manager = org.role !== 'member';
  const [move, setMove] = React.useState(0);
  const [store, setStore] = React.useState('');
  const [tab, setTab] = React.useState('board');
  const [cells, setCells] = React.useState(null);
  const [state, setState] = React.useState('saved');
  const week = monday(new Date(), move);
  const load = useLoad(`${base}/board?week=${week}${store ? `&store=${store}` : ''}`);
  const d = load.data;
  React.useEffect(() => {
    if (d) {
      setCells(d.cells);
      setState('saved');
    }
  }, [d]);
  // Saved by itself shortly after the last change.
  const send = async next => {
    try {
      await api('PUT', `${base}/week`, { week, store: d.store, cells: next });
      setState('saved');
    } catch (e) {
      setState(e.message);
    }
  };
  const timer = React.useRef(null);
  const waiting = React.useRef(null);
  const flush = () => {
    clearTimeout(timer.current);
    const next = waiting.current;
    waiting.current = null;
    if (next) return send(next);
    return undefined;
  };
  const change = next => {
    setCells(next);
    setState('saving');
    waiting.current = next;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  };
  const leave = act => async () => {
    await flush();
    act();
  };
  React.useEffect(() => {
    const ask = e => {
      if (waiting.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);
  if (load.error?.code === 'KIP_NO_PLAN')
    return (
      <div className="kip-stop">
        <h2>Chưa có gói đang chạy</h2>
        <p>
          {manager
            ? 'Chọn gói hoặc trả hóa đơn đang chờ để mở bảng ca. Dữ liệu cũ của bạn vẫn còn nguyên.'
            : 'Nhờ chủ quán chọn gói để mở bảng ca.'}
        </p>
        {manager && (
          <p>
            <a className="kip-button" href="/pricing">
              Chọn gói
            </a>{' '}
            <a href="/account/organization">Xem hóa đơn</a>
          </p>
        )}
      </div>
    );
  if (load.error) return <p role="alert">{load.error.message}</p>;
  if (!d || !cells) return <p role="status">Đang mở bảng ca…</p>;
  const total = sheet(d.staff, cells),
    warn = warnings(d.staff, cells),
    empty = !d.staff.length;
  const copy = async () => {
    const last = await api('GET', `${base}/board?week=${monday(new Date(), move - 1)}&store=${d.store}`);
    if (!Object.keys(last.cells).length) throw new Error('Tuần trước chưa có ca nào');
    change(last.cells);
  };
  const save = async () => {
    await flush();
    const f = await api('GET', `${base}/timesheet?week=${week}`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([f.csv], { type: 'text/csv' }));
    a.download = f.name;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <div className="kip-bar">
        <div className="kip-week">
          <button type="button" aria-label="Tuần trước" onClick={leave(() => setMove(move - 1))}>
            ‹
          </button>
          <strong>
            {dayOf(week, 0)} – {dayOf(week, 6)}
          </strong>
          <button type="button" aria-label="Tuần sau" onClick={leave(() => setMove(move + 1))}>
            ›
          </button>
          {move !== 0 && (
            <button type="button" onClick={leave(() => setMove(0))}>
              Tuần này
            </button>
          )}
        </div>
        {d.stores.length > 1 && (
          <Pick
            aria-label="Quán"
            value={d.store}
            onChange={v => leave(() => setStore(v))()}
            options={d.stores.map(s => [s.id, s.name])}
          />
        )}
        {manager && (
          <div className="kip-tabs">
            <button type="button" aria-pressed={tab === 'board'} onClick={() => setTab('board')}>
              Bảng ca
            </button>
            <button type="button" aria-pressed={tab === 'setup'} onClick={() => setTab('setup')}>
              Nhân viên và quán
            </button>
          </div>
        )}
        <span role="status" className="kip-state">
          {state === 'saved' ? 'Đã lưu' : state === 'saving' ? 'Đang lưu…' : `Chưa lưu được: ${state}`}
        </span>
      </div>
      {tab === 'setup' ? (
        <Setup base={base} data={d} reload={load.reload} />
      ) : empty ? (
        <div className="kip-stop">
          <h2>Thêm nhân viên trước</h2>
          <p>Ghi tên và lương mỗi giờ của từng người, rồi quay lại đây xếp ca.</p>
          {manager && (
            <button type="button" className="kip-button" onClick={() => setTab('setup')}>
              Thêm nhân viên
            </button>
          )}
        </div>
      ) : (
        <>
          <Board key={d.store} staff={d.staff} cells={cells} week={week} locked={!manager} onChange={change} />
          {manager && (
            <div className="kip-acts">
              <Action run={copy}>Chép tuần trước</Action>
              <Action run={async () => window.print()}>In bảng ca</Action>
              {d.limits.export ? (
                <Action run={save}>Tải bảng công (CSV)</Action>
              ) : (
                <Upgrade>Xuất bảng công có từ gói Một quán.</Upgrade>
              )}
            </div>
          )}
          <div className="kip-foot">
            {manager && (
              <section>
                <h2>Giờ công và lương tuần này</h2>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Nhân viên</th>
                      <th scope="col">Giờ</th>
                      <th scope="col">Lương tạm tính</th>
                    </tr>
                  </thead>
                  <tbody>
                    {total.map(p => (
                      <tr key={p.id}>
                        <td>{p.name}</td>
                        <td>{p.hours}</td>
                        <td>{vnd(p.pay)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Cộng</td>
                      <td>{total.reduce((n, p) => n + p.hours, 0)}</td>
                      <td>{vnd(total.reduce((n, p) => n + p.pay, 0))}</td>
                    </tr>
                  </tfoot>
                </table>
              </section>
            )}
            <section>
              <h2>Cần để ý</h2>
              {warn.length ? (
                <ul>
                  {warn.slice(0, 8).map(w => (
                    <li key={w}>{w}</li>
                  ))}
                  {warn.length > 8 && <li>và {warn.length - 8} điều nữa</li>}
                </ul>
              ) : (
                <p>Ca nào cũng có người, không ai bị quá giờ.</p>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}

export default function App() {
  const orgs = useLoad('/saas/organizations');
  const [id, setId] = React.useState(null);
  React.useEffect(() => {
    try {
      setId(window.localStorage.getItem('saas-org'));
    } catch {
      /* the first one is used */
    }
  }, []);
  const org = orgs.data?.find(o => o.id === id) ?? orgs.data?.[0];
  return (
    <div className="kip-app">
      <header>
        <h1>{org?.name ?? 'Bảng ca'}</h1>
        {orgs.data?.length > 1 && (
          <Pick
            aria-label="Đội"
            value={org.id}
            onChange={v => {
              setId(v);
              remember(v);
            }}
            options={orgs.data.map(o => [o.id, o.name])}
          />
        )}
        <a href="/account/organization">Gói và thành viên</a>
      </header>
      {orgs.error && <p role="alert">{orgs.error.message}</p>}
      {orgs.data?.length === 0 && (
        <div className="kip-stop">
          <h2>Bạn chưa có đội nào</h2>
          <p>Chọn một gói để tạo bảng ca đầu tiên, hoặc mở link mời mà chủ quán gửi cho bạn.</p>
          <a className="kip-button" href="/pricing">
            Chọn gói
          </a>
        </div>
      )}
      {org && <Planner key={org.id} org={org} />}
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
