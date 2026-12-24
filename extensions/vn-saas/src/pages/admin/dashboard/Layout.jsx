import Area from '@evershop/evershop/components/common/Area';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { money, Panel, useLoad } from '../../../ui/kit.js';
import { todoItems } from '../../../ui/todo.js';

const short = n =>
  (n >= 1e9
    ? `${+(n / 1e9).toFixed(1)} tỷ`
    : n >= 1e6
      ? `${+(n / 1e6).toFixed(1)} tr`
      : n >= 1e3
        ? `${Math.round(n / 1e3)}k`
        : String(n)
  ).replace('.', ',');
/** The next round number above the largest value, so the axis reads 0, half, whole. */
function ceiling(max) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 4, 5, 8, 10].map(k => k * p).find(v => v >= max);
}

function Figures({ f }) {
  const change = f.yesterday > 0 ? Math.round((f.today / f.yesterday - 1) * 100) : null;
  return (
    <dl className="admin-figures">
      <div>
        <dt>{_('Ordered today')}</dt>
        <dd>{money(f.today)}</dd>
        <dd className="note">
          {f.yesterday > 0
            ? `${change >= 0 ? '+' : '−'}${Math.abs(change)}% ${_('compared with yesterday')}`
            : _('No orders yesterday')}
        </dd>
      </div>
      <div>
        <dt>{_('Orders today')}</dt>
        <dd>{f.orders}</dd>
      </div>
      <div>
        <dt>{_('This month')}</dt>
        <dd>{money(f.month)}</dd>
      </div>
    </dl>
  );
}

function Todo({ t }) {
  const items = todoItems(t);
  return (
    <Panel title={_('To do')}>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {_('Nothing is waiting. New orders and invoices will appear here.')}
        </p>
      ) : (
        <ul className="admin-todo">
          {items.map(([n, label, url]) => (
            <li key={url}>
              <a href={url}>
                <strong>{n}</strong>
                <span>{label}</span>
                <svg
                  viewBox="0 0 20 20"
                  width="18"
                  height="18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M8 5l5 5-5 5" />
                </svg>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Sales({ data, range, setRange }) {
  const [at, setAt] = React.useState(null);
  const { sales, unit } = data;
  const top = ceiling(Math.max(...sales.map(s => s.total)));
  const name = (s, long) => {
    const [y, m, d] = s.day.split('-');
    return unit === 'month'
      ? long
        ? `${_('Month')} ${+m}/${y}`
        : `T${+m}`
      : long
        ? `${+d}/${+m}/${y}`
        : `${+d}/${+m}`;
  };
  const every = Math.ceil(sales.length / 7);
  const shown = at === null ? null : sales[at];
  const sum = sales.reduce((n, s) => n + s.total, 0);
  const orders = sales.reduce((n, s) => n + s.orders, 0);
  return (
    <Panel
      title={_('Sales')}
      actions={
        <div className="admin-range" role="group" aria-label={_('Period')}>
          {[
            ['7', _('7 days')],
            ['30', _('30 days')],
            ['12', _('12 months')]
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={range === k}
              onClick={() => {
                setAt(null);
                setRange(k);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <p className="mb-4 text-sm" aria-live="polite">
        {shown ? (
          <>
            <strong>{name(shown, true)}</strong>: {money(shown.total)}, {shown.orders} {_('orders')}
          </>
        ) : (
          <>
            <strong>{money(sum)}</strong>, {orders} {_('orders')}.{' '}
            <span className="text-muted-foreground">{_('Canceled orders are not counted.')}</span>
          </>
        )}
      </p>
      <div className="admin-chart" onMouseLeave={() => setAt(null)}>
        <div className="axis" aria-hidden="true">
          {[top, top / 2, 0].map(v => (
            <span key={v}>{short(v)}</span>
          ))}
        </div>
        <div
          className="plot"
          role="img"
          aria-label={`${_('Sales')}: ${sales.map(s => `${name(s, true)} ${money(s.total)}`).join('; ')}`}
        >
          {sales.map((s, i) => (
            <div
              key={s.day}
              className={`slot ${at === i ? 'is-on' : ''}`}
              onMouseEnter={() => setAt(i)}
              onClick={() => setAt(i)}
            >
              <div className="bar" style={{ height: `${s.total > 0 ? Math.max(1.5, (s.total / top) * 100) : 0}%` }} />
              <span className="label">{(sales.length - 1 - i) % every === 0 ? name(s) : ''}</span>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function LowStock({ low, count }) {
  return (
    <Panel
      title={_('Almost sold out')}
      actions={
        count > low.length && (
          <a className="text-sm underline underline-offset-4" href="/admin/products?ob=qty">
            {_('View all')} ({count})
          </a>
        )
      }
    >
      {low.length === 0 ? (
        <p className="text-sm text-muted-foreground">{_('Every tracked product has more than 2 left.')}</p>
      ) : (
        <ul className="admin-low">
          {low.map(p => (
            <li key={p.id}>
              <a href={`/admin/products/edit/${p.id}`}>
                <span>
                  <strong>{p.name}</strong>
                  {p.variant && <span className="text-muted-foreground"> {p.variant}</span>}
                </span>
                <span className={p.qty <= 0 ? 'out' : ''}>{p.qty <= 0 ? _('Sold out') : `${_('Left')} ${p.qty}`}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Replaces EverShop's dashboard frame (same name). leftSide and rightSide stay, so other extensions still fit. */
export default function DashboardLayout() {
  const [range, setRange] = React.useState('7');
  const loaded = useLoad(`/saas/admin/today?range=${range}`);
  const [data, setData] = React.useState(null);
  React.useEffect(() => {
    if (loaded.data) setData(loaded.data);
  }, [loaded.data]); // keep the old chart while the next one loads
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {loaded.error && (
        <p role="alert" className="text-sm text-destructive">
          {loaded.error.message}
        </p>
      )}
      {!data && !loaded.error && (
        <p role="status" className="text-sm text-muted-foreground">
          {_('Loading…')}
        </p>
      )}
      {data && <Figures f={data.figures} />}
      <div className="admin-dashboard">
        <div>
          {data && (
            <>
              <Todo t={data.todo} />
              <Sales data={data} range={range} setRange={setRange} />
            </>
          )}
          <Area id="leftSide" noOuter />
        </div>
        <div>
          {data && <LowStock low={data.low} count={data.todo.low} />}
          <Area id="rightSide" noOuter />
        </div>
      </div>
    </div>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
