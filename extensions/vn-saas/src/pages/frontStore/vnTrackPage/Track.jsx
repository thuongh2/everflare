import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api, date, money } from '../../../ui/kit.js';

const PATH = ['confirm', 'pick', 'ready', 'sent', 'done'];
const at = { unpaid: -1, confirm: 0, pick: 1, pack: 1, ready: 2, sent: 3, done: 4 };

/** Where the order is now. Refreshes by itself while something can still change. */
export default function Track() {
  const [d, setD] = React.useState(null);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    const id = window.location.pathname.split('/').filter(Boolean).pop();
    let timer;
    const ask = async () => {
      try {
        const x = await api('GET', `/orders-track/${id}`);
        setD(x);
        setError('');
        if (!['done', 'returned', 'canceled'].includes(x.step)) timer = setTimeout(ask, 15000);
      } catch (e) {
        setError(e.message);
      }
    };
    ask();
    return () => clearTimeout(timer);
  }, []);
  if (!d)
    return (
      <div className="page-width mx-auto max-w-3xl py-16">
        <p role={error ? 'alert' : 'status'}>{error || _('Loading…')}</p>
      </div>
    );
  const names = {
    confirm: _('Order placed'),
    pick: _('Confirmed, preparing'),
    ready: _('Packed'),
    sent: _('With the carrier'),
    done: _('Delivered')
  };
  const now = at[d.step] ?? -1;
  const over = ['canceled', 'returned'].includes(d.step);
  return (
    <div className="page-width mx-auto max-w-3xl space-y-10 py-12">
      <header>
        <h1 className="text-3xl font-semibold">{_('Order #${number}', { number: d.number })}</h1>
        <p className="mt-2 text-lg" role="status">
          {d.unpaid
            ? _('Waiting for your payment')
            : over
              ? d.step === 'canceled'
                ? _('This order was canceled')
                : _('The parcel went back to the store')
              : names[PATH[now]]}
        </p>
        {d.unpaid && (
          <a
            className="mt-4 inline-flex h-12 items-center rounded-md bg-primary px-5 font-semibold text-primary-foreground"
            href={d.payUrl}
          >
            {_('Pay ${amount}', { amount: money(d.total) })}
          </a>
        )}
      </header>
      {!over && (
        <ol className="vn-track grid gap-4 sm:grid-cols-5 sm:gap-0">
          {PATH.map((s, i) => (
            <li
              key={s}
              aria-current={i === now ? 'step' : undefined}
              className={`flex gap-3 border-t-4 pt-3 sm:block sm:pr-4 ${i <= now ? 'border-primary' : 'border-border text-muted-foreground'}`}
            >
              <p className={i === now ? 'font-semibold' : ''}>{names[s]}</p>
              {d.times[s] && i <= now && <p className="text-sm text-muted-foreground">{date(d.times[s], true)}</p>}
            </li>
          ))}
        </ol>
      )}
      {d.parcel && (
        <section>
          <h2 className="mb-3 text-xl font-semibold">{_('Delivery')}</h2>
          <p>
            {d.parcel.carrier && `${d.parcel.carrier}, `}
            {_('tracking code')} <strong className="select-all">{d.parcel.code}</strong>{' '}
            {/^https?:/.test(d.parcel.url ?? '') && (
              <a className="underline" href={d.parcel.url} rel="noreferrer">
                {_('Carrier page')}
              </a>
            )}
          </p>
          <ul className="mt-4 space-y-3">
            {d.events.map((e, i) => (
              <li
                key={i}
                className={`grid grid-cols-[10rem_minmax(0,1fr)] gap-3 ${i ? 'text-muted-foreground' : 'font-medium'}`}
              >
                <time>{date(e.at, true)}</time>
                <span>
                  {e.text}
                  {e.note && `. ${e.note}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="mb-3 text-xl font-semibold">{_('In this order')}</h2>
        <ul className="divide-y divide-border border-y border-border">
          {d.items.map((i, n) => (
            <li key={n} className="flex items-center gap-4 py-3">
              {i.image && <img src={i.image} alt="" width="56" height="68" className="h-[68px] w-14 object-cover" />}
              <span className="flex-1">
                {i.name}
                {i.variant && <span className="block text-sm text-muted-foreground">{i.variant}</span>}
              </span>
              <span>× {i.qty}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-right text-lg font-semibold">{money(d.total)}</p>
      </section>
      <p>
        <a className="underline" href="/yeu-cau">
          {_('Something is wrong with this order')}
        </a>
      </p>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
