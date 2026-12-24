import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, money, Panel } from '../../../ui/kit.js';
import { goPay } from '../../../ui/pay.js';

/** Pay for an order: after a gateway sends the customer back, to try again, or to see where to transfer. */
export default function Payment() {
  const [d, setD] = React.useState(null);
  const [error, setError] = React.useState(null);
  const [method, setMethod] = React.useState('');
  const [turns, setTurns] = React.useState(0);
  const [query, setQuery] = React.useState(null);
  const id = React.useRef('');
  const ask = async () => {
    try {
      const out = await api('GET', `/saas/pay/orders/${id.current}?check=1`);
      setD(out);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
    setTurns(n => n + 1);
  };
  React.useEffect(() => {
    id.current = window.location.pathname.split('/').filter(Boolean).pop();
    setQuery(new URLSearchParams(window.location.search));
    ask();
  }, []);
  const back = query?.has('back');
  const failed = query?.has('failed') || (back && d?.last?.failed);
  const transfer = d?.method === 'bank_transfer';
  const waiting = d?.state === 'unpaid' && !transfer && !failed;
  // Gateways usually answer within seconds. Ask often at first, then every 10 seconds for about ten minutes.
  React.useEffect(() => {
    if (!d || d.state !== 'unpaid' || turns > 70) return undefined;
    const t = setTimeout(ask, turns < 10 ? 3000 : 10000);
    return () => clearTimeout(t);
  }, [d, turns]);
  React.useEffect(() => {
    if (d?.state === 'paid' && back) window.location.replace(`/checkout/success/${id.current}`);
  }, [d, back]);
  if (!d)
    return (
      <div className="page-width mx-auto max-w-xl py-16">
        <p role={error ? 'alert' : 'status'}>{error ?? _('Checking the payment…')}</p>
      </div>
    );
  const pick = method || d.methods.find(m => m.code === d.method)?.code || d.methods[0]?.code || '';
  return (
    <div className="page-width mx-auto max-w-xl space-y-6 py-12">
      <div>
        <h1 className="text-2xl font-semibold">{_('Payment for order #${number}', { number: d.number })}</h1>
        <p className="mt-1 text-lg">{money(d.total)}</p>
      </div>
      {d.state === 'paid' && (
        <Panel title={_('This order is paid')}>
          <a className="underline" href={`/checkout/success/${id.current}`}>
            {_('See the order')}
          </a>
        </Panel>
      )}
      {d.state === 'canceled' && (
        <Panel
          title={_('This order was canceled')}
          note={_('If money already left your account, we will send it back. Contact us with the order number.')}
        >
          <a className="underline" href="/">
            {_('Back to the store')}
          </a>
        </Panel>
      )}
      {d.state === 'unpaid' && (
        <>
          <div role="status">
            {failed && (
              <Panel
                title={_('The payment did not go through')}
                note={d.last?.message ?? _('The payment page could not be opened. Try again or choose another method.')}
              />
            )}
            {waiting && back && (
              <Panel
                title={_('Waiting for ${name} to confirm', { name: d.last?.name ?? '' })}
                note={_('This page updates by itself. If you have paid, do not pay again.')}
              />
            )}
          </div>
          {transfer && d.bank && <Bank d={d} />}
          {d.methods.length > 0 && !(transfer && d.bank) && (
            <Panel
              title={
                failed ? _('Choose how to pay') : back ? _('Not paid yet? Choose how to pay') : _('Choose how to pay')
              }
            >
              <fieldset className="space-y-2">
                <legend className="sr-only">{_('Choose how to pay')}</legend>
                {d.methods.map(m => (
                  <label
                    key={m.code}
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border p-3 ${pick === m.code ? 'border-primary' : 'border-border'}`}
                  >
                    <input
                      type="radio"
                      name="method"
                      value={m.code}
                      checked={pick === m.code}
                      onChange={() => setMethod(m.code)}
                    />
                    <span>{m.name}</span>
                  </label>
                ))}
              </fieldset>
              <div className="mt-4">
                <Action variant="default" size="lg" run={() => goPay(`/saas/pay/orders/${id.current}`, pick)}>
                  {_('Pay ${amount}', { amount: money(d.total) })}
                </Action>
              </div>
            </Panel>
          )}
          {!transfer && d.bank && (
            <details className="rounded-lg border border-border p-5">
              <summary className="cursor-pointer font-medium">{_('Transfer to our account yourself')}</summary>
              <div className="mt-4">
                <Bank d={d} plain />
              </div>
            </details>
          )}
          {!d.methods.length && !d.bank && <p>{_('Online payment is not available yet. Contact us to pay.')}</p>}
        </>
      )}
    </div>
  );
}
function Bank({ d, plain }) {
  const body = (
    <dl className="space-y-3 text-sm">
      <div>
        <dt className="text-muted-foreground">{_('Account')}</dt>
        <dd className="whitespace-pre-line font-medium">{d.bank.text}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{_('Amount')}</dt>
        <dd className="font-medium">{money(d.total)}</dd>
      </div>
      <div>
        <dt className="text-muted-foreground">{_('Transfer note')}</dt>
        <dd className="flex items-center gap-3 font-medium">
          <code>{d.bank.note}</code>
          <Action done={_('Copied')} run={() => navigator.clipboard.writeText(d.bank.note)}>
            {_('Copy command')}
          </Action>
        </dd>
      </div>
    </dl>
  );
  return plain ? (
    body
  ) : (
    <Panel
      title={_('Transfer the money to finish')}
      note={_(
        'We confirm the order when we have received the transfer. Write the transfer note exactly, so we can find it.'
      )}
    >
      {body}
    </Panel>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
