import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import {
  Action,
  AdminPage,
  api,
  date,
  Field,
  Form,
  List,
  money,
  Num,
  Panel,
  Pick,
  Text,
  useLoad
} from '../../../ui/kit.js';
import { Suggest } from '../../../ui/suggest.js';

/** The slip opens in a frame and prints, so no pop-up is blocked. */
async function print(id) {
  const { html } = await api('POST', `/saas/admin/warehouse/orders/${id}/slip`);
  document.getElementById('vn-slip')?.remove();
  const frame = Object.assign(document.createElement('iframe'), { id: 'vn-slip', srcdoc: html, title: 'slip' });
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  frame.onload = () => frame.contentWindow.print();
  document.body.append(frame);
}
const Items = ({ items, checks }) => (
  <ul className="divide-y divide-border">
    {items?.map(i => (
      <li key={i.id} className="flex items-center gap-3 py-2">
        {i.image && <img src={i.image} alt="" width="40" height="48" className="h-12 w-10 rounded object-cover" />}
        <div className="min-w-0 flex-1">
          <p>
            {i.name}
            {i.variant && `, ${i.variant}`}
          </p>
          <p className="break-all text-muted-foreground">
            {i.sku}
            {i.place && `. ${_('Shelf')} ${i.place}`}
          </p>
        </div>
        <strong className="whitespace-nowrap tabular-nums">
          {checks ? `${checks[i.sku] ?? 0} / ${i.qty}` : `× ${i.qty}`}
        </strong>
      </li>
    ))}
  </ul>
);
/** Every piece is scanned or tapped before the parcel can be closed. */
function Pack({ o, act }) {
  const [got, setGot] = React.useState({});
  const [code, setCode] = React.useState('');
  const [wrong, setWrong] = React.useState('');
  const add = sku => {
    const line = o.items.find(i => i.sku.toLowerCase() === sku.trim().toLowerCase());
    if (!line) setWrong(_('${sku} is not in this order', { sku }));
    else if ((got[line.sku] ?? 0) >= line.qty) setWrong(_('${sku} is already complete', { sku: line.sku }));
    else {
      setWrong('');
      setGot({ ...got, [line.sku]: (got[line.sku] ?? 0) + 1 });
    }
    setCode('');
  };
  const full = o.items.every(i => (got[i.sku] ?? 0) === i.qty);
  return (
    <div className="space-y-3">
      <Items items={o.items} checks={got} />
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={e => {
          e.preventDefault();
          if (code.trim()) add(code);
        }}
      >
        <Field label={_('Scan or type the SKU')}>
          <Text value={code} onChange={setCode} autoComplete="off" />
        </Field>
        <Action
          run={async () => {
            const left = o.items.find(i => (got[i.sku] ?? 0) < i.qty);
            if (left) add(left.sku);
          }}
        >
          {_('Tick the next piece')}
        </Action>
      </form>
      {wrong && (
        <p role="alert" className="text-destructive">
          {wrong}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Action variant="default" disabled={!full} run={act({ do: 'next', step: 'pack' })}>
          {_('Parcel is packed')}
        </Action>
        <Action run={() => print(o.id)}>{_('Print the slip')}</Action>
        <Action variant="ghost" run={act({ do: 'back' })}>
          {_('Back one step')}
        </Action>
      </div>
    </div>
  );
}
function Send({ o, carriers, act }) {
  const sorted = [...carriers].sort((a, b) => b.auto - a.auto);
  const [v, setV] = React.useState({ carrier: sorted[0].code, code: '' });
  const auto = carriers.find(c => c.code === v.carrier)?.auto;
  return (
    <Form submit={_('Hand over to the carrier')} onSubmit={act({ do: 'send', carrier: v.carrier, code: v.code })}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('Carrier')}>
          <Pick
            value={v.carrier}
            onChange={carrier => setV({ ...v, carrier })}
            options={sorted.map(c => [c.code, c.name])}
          />
        </Field>
        <Field label={_('Tracking code')} hint={auto ? _('Leave empty: the carrier gives one.') : undefined}>
          <Text required={!auto} maxLength="60" value={v.code} onChange={code => setV({ ...v, code })} />
        </Field>
      </div>
      <span className="mr-2 inline-flex gap-2">
        <Action run={() => print(o.id)}>{_('Print the slip')}</Action>
        <Action variant="ghost" run={act({ do: 'back' })}>
          {_('Back one step')}
        </Action>
      </span>
    </Form>
  );
}
function Road({ o, reload }) {
  const [note, setNote] = React.useState('');
  const p = o.parcel;
  if (!p) return null;
  return (
    <div className="space-y-3">
      <p>
        {p.carrier}, <span className="select-all">{p.code}</span>. <strong>{p.label}</strong>
      </p>
      {p.next.length > 0 && (
        <>
          <Field label={_('Note, needed when delivery failed')}>
            <Text maxLength="300" value={note} onChange={setNote} />
          </Field>
          <div className="flex flex-wrap gap-2">
            {p.next.map(([s, label], i) => (
              <Action
                key={s}
                variant={i ? 'outline' : 'default'}
                disabled={s === 'attempt_fail' && !note.trim()}
                confirm={s === 'returned' ? _('The goods go back to stock and the order ends. Continue?') : undefined}
                done={_('Saved')}
                run={async () => {
                  await api('POST', `/saas/admin/warehouse/parcels/${p.id}`, { status: s, note });
                  setNote('');
                  await reload();
                }}
              >
                {label}
              </Action>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function Order({ o, carriers, reload }) {
  const [ask, setAsk] = React.useState(null);
  const [said, setSaid] = React.useState('');
  const act = body => async () => {
    await api('POST', `/saas/admin/warehouse/orders/${o.id}`, body);
    setAsk(null);
    setSaid('');
    await reload();
  };
  const before = ['confirm', 'pick', 'pack', 'ready'].includes(o.step);
  return (
    <li className="grid gap-5 py-5 text-sm md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="space-y-1">
        <p className="text-base font-semibold">
          <a className="hover:underline" href={`/admin/order/edit/${o.id}`}>
            #{o.number}
          </a>{' '}
          <span className="font-normal">{money(o.total)}</span>
        </p>
        <p>
          {o.unpaid
            ? _('Waiting for the money')
            : o.cod
              ? _('Cash on delivery')
              : /captured$|^paid$/.test(o.payment)
                ? _('Paid')
                : o.methodName}
          . {date(o.at, true)}
        </p>
        <p>
          {o.name},{' '}
          <a className="underline" href={`tel:${o.phone}`}>
            {o.phone}
          </a>
        </p>
        <p className="text-muted-foreground">{o.address}</p>
        {o.note && (
          <p>
            {_('Customer note')}: {o.note}
          </p>
        )}
        {o.canceled_before > 0 && (
          <p className="font-medium">
            {_('This customer canceled ${n} orders before', { n: String(o.canceled_before) })}
          </p>
        )}
        {o.calls > 0 && (
          <p>
            {_('Called ${n} times', { n: String(o.calls) })}: {o.remark}
          </p>
        )}
      </div>
      <div className="space-y-3">
        {o.step !== 'pack' && <Items items={o.items} />}
        {o.step === 'confirm' &&
          (o.unpaid ? (
            <p>
              {_('Confirm the money on the order page first. Then this order can go on.')}{' '}
              <a className="underline" href={`/admin/order/edit/${o.id}`}>
                {_('Open the order')}
              </a>
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Action variant="default" run={act({ do: 'next', step: 'confirm' })}>
                {_('Confirm the order')}
              </Action>
              <Action run={async () => setAsk('called')}>{_('Write down a call')}</Action>
            </div>
          ))}
        {o.step === 'pick' && (
          <Action variant="default" run={act({ do: 'next', step: 'pick' })}>
            {_('All pieces picked')}
          </Action>
        )}
        {o.step === 'pack' && <Pack o={o} act={act} />}
        {o.step === 'ready' && <Send o={o} carriers={carriers} act={act} />}
        {o.step === 'sent' && <Road o={o} reload={reload} />}
        {before && !ask && (
          <Action variant="ghost" run={async () => setAsk('cancel')}>
            {_('Cancel the order')}
          </Action>
        )}
        {ask && (
          <div className="rounded-md bg-muted/50 p-4">
            <Form
              submit={ask === 'cancel' ? _('Cancel the order') : _('Save')}
              onSubmit={act(ask === 'cancel' ? { do: 'cancel', reason: said } : { do: 'called', note: said })}
            >
              <Field label={ask === 'cancel' ? _('Reason') : _('What happened on the call')}>
                <Text required maxLength="200" value={said} onChange={setSaid} />
              </Field>
              <button type="button" className="mr-3 underline" onClick={() => setAsk(null)}>
                {_('Close')}
              </button>
            </Form>
          </div>
        )}
      </div>
    </li>
  );
}
const EMPTY = () => ({
  confirm: _('No order waits for confirmation.'),
  pick: _('Nothing to pick.'),
  pack: _('Nothing to pack.'),
  ready: _('No parcel waits for a carrier.'),
  sent: _('No parcel is on the road.'),
  returned: _('No returned parcel in the last 30 days.')
});
function Orders({ step, data, reload }) {
  const picks = useLoad(step === 'pick' ? '/saas/admin/warehouse/picks' : null);
  return (
    <>
      {step === 'pick' && picks.data?.length > 0 && (
        <Panel
          title={_('Pick list')}
          note={_('Every piece for the orders below, in shelf order. Walk the shelves once.')}
        >
          <List
            from={picks}
            columns={[
              [_('Shelf'), p => <strong>{p.place ?? ''}</strong>],
              [
                _('Product'),
                p => (
                  <>
                    {p.name}
                    {p.variant && `, ${p.variant}`}
                    <br />
                    <span className="text-muted-foreground">{p.id}</span>
                  </>
                )
              ],
              [_('Quantity'), p => p.qty],
              [_('Orders'), p => p.orders]
            ]}
          />
        </Panel>
      )}
      <Panel>
        {data.orders.length ? (
          <ul className="-my-5 divide-y divide-border">
            {data.orders.map(o => (
              <Order key={`${o.id}${o.step}`} o={o} carriers={data.carriers} reload={reload} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{EMPTY()[step]}</p>
        )}
      </Panel>
    </>
  );
}
function Cod() {
  const list = useLoad('/saas/admin/warehouse/cod');
  const [on, setOn] = React.useState([]);
  const [ref, setRef] = React.useState('');
  const [failed, setFailed] = React.useState([]);
  const sum = (list.data ?? []).filter(o => on.includes(o.id)).reduce((n, o) => n + o.total, 0);
  return (
    <Panel
      title={_('Cash collected by carriers')}
      note={_(
        'Delivered orders whose cash has not reached you. When the carrier pays, tick the orders in the statement and enter its number.'
      )}
    >
      <List
        from={list}
        empty={_('No cash is outstanding.')}
        columns={[
          [
            '',
            o => (
              <input
                type="checkbox"
                className="h-4 w-4"
                aria-label={`#${o.number}`}
                checked={on.includes(o.id)}
                onChange={e => setOn(e.target.checked ? [...on, o.id] : on.filter(x => x !== o.id))}
              />
            )
          ],
          [_('Order'), o => `#${o.number}`],
          [_('Tracking code'), o => o.code],
          [_('Delivered'), o => date(o.at, true)],
          [_('Amount'), o => money(o.total)]
        ]}
      />
      {on.length > 0 && (
        <div className="mt-5">
          <Form
            className="flex flex-wrap items-end gap-3"
            submit={_('Confirm ${amount}', { amount: money(sum) })}
            onSubmit={async () => {
              const r = await api('POST', '/saas/admin/warehouse/cod', { reference: ref, orders: on });
              setFailed(r.failed);
              setOn([]);
              setRef('');
              await list.reload();
            }}
          >
            <Field label={_('Statement number')}>
              <Text required maxLength="50" value={ref} onChange={setRef} />
            </Field>
          </Form>
        </div>
      )}
      {failed.map(f => (
        <p key={f.number} role="alert" className="mt-2 text-sm text-destructive">
          #{f.number}: {f.why}
        </p>
      ))}
    </Panel>
  );
}
function Stock() {
  const [word, setWord] = React.useState('');
  const [search, setSearch] = React.useState('');
  const list = useLoad(`/saas/admin/stock?search=${encodeURIComponent(search)}`);
  const log = useLoad('/saas/admin/stock/moves');
  const empty = () => [{ key: 0, sku: '', qty: '', place: '' }];
  const [v, setV] = React.useState({ kind: 'receive', note: '', lines: empty() });
  const known = React.useMemo(() => (list.data ?? []).map(s => [s.sku, s.name]), [list.data]);
  const line = (key, k, value) =>
    setV(o => ({ ...o, lines: o.lines.map(l => (l.key === key ? { ...l, [k]: value } : l)) }));
  return (
    <>
      <Panel title={_('Receive goods or count stock')}>
        <Form
          submit={v.kind === 'receive' ? _('Add to stock') : _('Set the counted stock')}
          done={_('Saved')}
          onSubmit={async () => {
            await api('POST', '/saas/admin/stock', {
              kind: v.kind,
              note: v.note,
              lines: v.lines
                .filter(l => l.sku.trim())
                .map(({ sku, qty, place }) => ({ sku: sku.trim(), qty, place: place.trim() }))
            });
            setV({ kind: v.kind, note: '', lines: empty() });
            await Promise.all([list.reload(), log.reload()]);
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={_('What are you doing?')}>
              <Pick
                value={v.kind}
                onChange={kind => setV({ ...v, kind })}
                options={[
                  ['receive', _('Receiving goods')],
                  ['count', _('Counting the shelf')]
                ]}
              />
            </Field>
            <Field label={v.kind === 'receive' ? _('Supplier, delivery note') : _('Reason')}>
              <Text required maxLength="200" value={v.note} onChange={note => setV({ ...v, note })} />
            </Field>
          </div>
          {v.lines.map(l => (
            <div key={l.key} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
              <Field label="SKU">
                <Suggest required options={known} value={l.sku} onChange={x => line(l.key, 'sku', x)} />
              </Field>
              <Field label={v.kind === 'receive' ? _('Quantity added') : _('Quantity on the shelf')}>
                <Num required min={v.kind === 'receive' ? 1 : 0} value={l.qty} onChange={x => line(l.key, 'qty', x)} />
              </Field>
              <Field label={_('Shelf')}>
                <Text maxLength="30" value={l.place} onChange={x => line(l.key, 'place', x)} />
              </Field>
            </div>
          ))}
          <span className="mr-2">
            <Action
              run={async () =>
                setV(o => ({ ...o, lines: [...o.lines, { key: o.lines.at(-1).key + 1, sku: '', qty: '', place: '' }] }))
              }
            >
              {_('Add a line')}
            </Action>
          </span>
        </Form>
      </Panel>
      <Panel
        title={_('Stock')}
        note={_('Lowest first, up to 200 rows. Orders not yet sent are already taken off.')}
        actions={
          <form
            className="flex items-end gap-2"
            onSubmit={e => {
              e.preventDefault();
              setSearch(word);
            }}
          >
            <Field label={_('Name, SKU or shelf')}>
              <Text value={word} onChange={setWord} />
            </Field>
            <Action type="submit" run={async () => setSearch(word)}>
              {_('Search')}
            </Action>
          </form>
        }
      >
        <List
          from={list}
          empty={_('No product matches.')}
          columns={[
            [_('Shelf'), s => s.place],
            [
              _('Product'),
              s => (
                <>
                  <a className="hover:underline" href={`/admin/products/edit/${s.id}`}>
                    {s.name}
                  </a>
                  {s.variant && `, ${s.variant}`}
                  <br />
                  <span className="text-muted-foreground">{s.sku}</span>
                </>
              )
            ],
            [_('Can be sold'), s => <strong className={s.qty <= 2 ? 'text-destructive' : ''}>{s.qty}</strong>],
            [_('Held for orders'), s => s.held],
            [_('On the shelf now'), s => s.qty + s.held]
          ]}
        />
      </Panel>
      <Panel title={_('Stock log')} note={_('The last 200 changes.')}>
        <List
          from={log}
          empty={_('Nothing recorded yet.')}
          columns={[
            [_('Time'), m => date(m.at, true)],
            [
              _('Product'),
              m => (
                <>
                  {m.name}
                  <br />
                  <span className="text-muted-foreground">{m.sku}</span>
                </>
              )
            ],
            [_('Change'), m => <strong>{m.delta > 0 ? `+${m.delta}` : m.delta}</strong>],
            [_('Stock after'), m => m.balance],
            [
              _('Reason'),
              m => (
                <>
                  {m.label}
                  {m.note && `. ${m.note}`}
                  <br />
                  <span className="text-muted-foreground">{m.by}</span>
                </>
              )
            ]
          ]}
        />
      </Panel>
    </>
  );
}

const FLOW = ['confirm', 'pick', 'pack', 'ready', 'sent', 'returned'];
export default function Warehouse() {
  const [tab, setTab] = React.useState('confirm');
  const from = useLoad(`/saas/admin/warehouse?step=${FLOW.includes(tab) ? tab : 'confirm'}`);
  const [counts, setCounts] = React.useState({});
  React.useEffect(() => {
    const h = window.location.hash.slice(1);
    if ([...FLOW, 'cod', 'stock'].includes(h)) setTab(h);
  }, []);
  React.useEffect(() => {
    if (from.data) setCounts(from.data.counts);
  }, [from.data]);
  React.useEffect(() => {
    const t = setInterval(from.reload, 20000);
    return () => clearInterval(t);
  }, [from.reload]);
  const names = {
    confirm: _('Confirm'),
    pick: _('Pick'),
    pack: _('Pack'),
    ready: _('Hand over'),
    sent: _('On the road'),
    returned: _('Returned'),
    cod: _('COD cash'),
    stock: _('Stock')
  };
  return (
    <AdminPage title={_('Warehouse')}>
      <nav aria-label={_('Warehouse')} className="flex gap-6 overflow-x-auto border-b border-border">
        {[...FLOW, 'cod', 'stock'].map(id => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setTab(id);
              window.history.replaceState(null, '', `#${id}`);
            }}
            className={`-mb-px whitespace-nowrap border-b-2 py-2.5 text-sm ${tab === id ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {names[id]}
            {counts[id] > 0 && <span className="ml-1.5 font-semibold text-foreground">{counts[id]}</span>}
          </button>
        ))}
      </nav>
      {tab === 'cod' ? (
        <Cod />
      ) : tab === 'stock' ? (
        <Stock />
      ) : (
        <>
          {from.error && (
            <p role="alert" className="text-sm text-destructive">
              {from.error.message}
            </p>
          )}
          {from.data ? (
            <Orders key={tab} step={tab} data={from.data} reload={from.reload} />
          ) : (
            !from.error && <p className="text-sm">{_('Loading…')}</p>
          )}
        </>
      )}
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
