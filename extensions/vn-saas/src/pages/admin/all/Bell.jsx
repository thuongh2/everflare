import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api } from '../../../ui/kit.js';
import { todoItems } from '../../../ui/todo.js';

const EVERY = 60e3;
const SEEN = 'vn-bell-seen';
const QUERY = `query Query { orders(filters: [{ key: "limit", operation: eq, value: "8" }]) { items { uuid orderNumber customerFullName customerEmail billingAddress { recipient } editUrl createdAt { value } grandTotal { text } } } }`;

/** EverShop sends the time as milliseconds in a string. */
const time = order => Number(order.createdAt.value) || Date.parse(order.createdAt.value) || 0;
function ago(at) {
  const minutes = Math.max(0, Math.round((Date.now() - at) / 60e3));
  if (minutes < 1) return _('just now');
  if (minutes < 60) return _('${n} minutes ago', { n: String(minutes) });
  if (minutes < 1440) return _('${n} hours ago', { n: String(Math.round(minutes / 60)) });
  return new Date(at).toLocaleDateString('vi-VN');
}
/** Until the bell is opened once in this browser, orders and requests of the last day count as new. */
const readSeen = () => {
  try {
    return Number(localStorage.getItem(SEEN)) || Date.now() - 864e5;
  } catch {
    return Date.now() - 864e5;
  }
};

/** New orders, customer requests and waiting work, checked every minute while the tab is in view. */
export default function Bell() {
  const [data, setData] = React.useState(null);
  const [failed, setFailed] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  const [seen, setSeen] = React.useState(Infinity);
  const box = React.useRef(null);
  const button = React.useRef(null);
  const newest = React.useRef(null);

  const load = React.useCallback(async () => {
    if (window.location.pathname.endsWith('/login')) return;
    try {
      const [today, reply] = await Promise.all([
        api('GET', '/saas/admin/today?range=7'),
        fetch('/api/admin/graphql', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ query: QUERY })
        }).then(r => r.json())
      ]);
      const orders = reply.data.orders.items;
      const top = orders.length ? Math.max(...orders.map(time)) : 0;
      if (newest.current !== null)
        orders
          .filter(o => time(o) > newest.current)
          .reverse()
          .forEach(o =>
            toast(_('New order ${number}: ${total}', { number: `#${o.orderNumber}`, total: o.grandTotal.text }), {
              action: {
                label: _('Open'),
                onClick: () => {
                  window.location.href = o.editUrl;
                }
              }
            })
          );
      const asked = today.asked ?? [];
      if (newest.current !== null && asked.some(at => at > newest.current))
        toast(_('A customer sent a request'), {
          action: {
            label: _('Open'),
            onClick: () => {
              window.location.href = '/admin/saas/requests';
            }
          }
        });
      newest.current = Math.max(newest.current ?? 0, top, ...asked);
      setData({ orders, asked, todo: todoItems(today.todo) });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  React.useEffect(() => {
    setSeen(readSeen());
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, EVERY);
    const back = () => {
      if (!document.hidden) load();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, []);
  React.useEffect(() => {
    if (!open) return undefined;
    const outside = e => {
      if (!box.current.contains(e.target)) setOpen(false);
    };
    const key = e => {
      if (e.key === 'Escape') {
        setOpen(false);
        button.current.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  const times = data ? [...data.orders.map(time), ...data.asked] : [];
  const fresh = times.filter(at => at > seen).length;
  const toggle = () => {
    // The dots stay while the list is open and are gone the next time.
    if (open) {
      setSeen(readSeen());
      setOpen(false);
      return;
    }
    if (times.length)
      try {
        localStorage.setItem(SEEN, String(Math.max(...times)));
      } catch {
        /* private window: everything counts as new again next time */
      }
    setOpen(true);
    load();
  };
  React.useEffect(() => {
    if (!open && data) setSeen(readSeen());
  }, [open]);
  return (
    <div className="bell" ref={box}>
      <button
        ref={button}
        type="button"
        className="bell__button"
        aria-expanded={open}
        aria-label={fresh ? _('Notifications, ${n} new', { n: String(fresh) }) : _('Notifications')}
        onClick={toggle}
      >
        <svg
          viewBox="0 0 20 20"
          width="19"
          height="19"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M5 8.5a5 5 0 0 1 10 0c0 4 1.5 5 1.5 5h-13S5 12.5 5 8.5zM8.2 16.2a2 2 0 0 0 3.6 0" />
        </svg>
        {fresh > 0 && !open && (
          <span className="bell__count" aria-hidden="true">
            {fresh > 7 ? '8+' : fresh}
          </span>
        )}
      </button>
      {open && (
        <div className="bell__panel" role="dialog" aria-label={_('Notifications')}>
          {failed && <p role="alert">{_('Could not reach the store. Check your connection.')}</p>}
          {!data && !failed && <p>{_('Loading…')}</p>}
          {data && (
            <>
              <h2>{_('To do')}</h2>
              {data.todo.length ? (
                <ul>
                  {data.todo.map(([n, label, url]) => (
                    <li key={label}>
                      <a href={url}>
                        <strong>{n}</strong> {label}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{_('Nothing is waiting.')}</p>
              )}
              <h2>{_('Latest orders')}</h2>
              {data.orders.length ? (
                <ul>
                  {data.orders.map(o => (
                    <li key={o.uuid}>
                      <a className={time(o) > seen ? 'is-new' : undefined} href={o.editUrl}>
                        <span>
                          <strong>#{o.orderNumber}</strong>{' '}
                          {o.customerFullName || o.billingAddress?.recipient || o.customerEmail}
                        </span>
                        <span>{o.grandTotal.text}</span>
                        <small>
                          {time(o) > seen && <b>{_('New')}</b>}
                          {ago(time(o))}
                        </small>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{_('No orders yet.')}</p>
              )}
              <a className="bell__all" href="/admin/orders">
                {_('See all orders')}
              </a>
              <a className="bell__set" href="/admin/setting/notifications">
                {_('Send news to Telegram or Zalo')}
              </a>
            </>
          )}
        </div>
      )}
    </div>
  );
}
export const layout = { areaId: 'header', sortOrder: 49 };
