import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, AdminPage, api, date, List, money, Panel, Pick, Status, Text, useLoad } from '../../../ui/kit.js';

const For = ({ p }) =>
  p.orderId ? (
    <a className="underline" href={`/admin/order/edit/${p.orderId}`}>
      {_('Order')} #{p.orderNumber}
    </a>
  ) : p.organization ? (
    <a className="underline" href="/admin/saas/subscriptions">
      {p.organization}
    </a>
  ) : null;
const Reference = ({ p }) => (
  <>
    <span className="break-all">{p.reference}</span>
    {p.manual && (
      <span className="block text-xs text-muted-foreground">{_('confirmed by ${who}', { who: p.by ?? '' })}</span>
    )}
  </>
);

function Resolve({ p, saved }) {
  const [note, setNote] = React.useState('');
  return (
    <div className="flex min-w-64 flex-col gap-2">
      {p.canRefund && (
        <Action
          done={_('Money sent back')}
          confirm={_('Send ${amount} back to the customer?', { amount: money(p.amount) })}
          run={async () => {
            try {
              await api('POST', `/saas/admin/payments/${p.id}/refund`);
            } finally {
              saved();
            }
          }}
        >
          {_('Send it back')}
        </Action>
      )}
      <span className="flex gap-2">
        <Text
          aria-label={_('What you did')}
          placeholder={_('For example: refunded on 5 May')}
          maxLength={150}
          value={note}
          onChange={setNote}
        />
        <Action
          disabled={!note.trim()}
          done={_('Marked as done')}
          run={async () => {
            await api('POST', `/saas/admin/payments/${p.id}/resolve`, { note });
            saved();
          }}
        >
          {_('Done')}
        </Action>
      </span>
    </div>
  );
}

export default function Payments() {
  const from = useLoad('/saas/admin/payments');
  const [method, setMethod] = React.useState('');
  const [find, setFind] = React.useState('');
  const d = from.data;
  if (!d)
    return (
      <AdminPage title={_('Payments')}>
        <p role={from.error ? 'alert' : 'status'} className="text-sm">
          {from.error?.message ?? _('Loading…')}
        </p>
      </AdminPage>
    );
  const name = p => d.methods[p] ?? p;
  const list = d.list.filter(
    p =>
      (!method || p.provider === method) &&
      `${p.reference} ${p.orderNumber ?? ''} ${p.organization ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())
  );
  const sending = d.refunds.some(r => r.status === 'sending');
  return (
    <AdminPage title={_('Payments')}>
      {d.review.length > 0 && (
        <Panel
          title={_('Payments to check')}
          note={_(
            'The money arrived but could not be used: a wrong amount, a canceled order, or paid twice. Send it back or settle it with the customer.'
          )}
        >
          <List
            from={{ data: d.review }}
            columns={[
              [_('Received'), p => date(p.at, true)],
              [_('Amount'), p => <strong className="whitespace-nowrap font-medium">{money(p.amount)}</strong>],
              [_('For'), p => <For p={p} />],
              [
                _('Method'),
                p => (
                  <>
                    {name(p.provider)}
                    <br />
                    <span className="text-xs text-muted-foreground">
                      <Reference p={p} />
                    </span>
                  </>
                )
              ],
              [_('Problem'), p => p.note],
              ['', p => <Resolve p={p} saved={from.reload} />]
            ]}
          />
        </Panel>
      )}
      {d.totals.length > 0 && (
        <Panel title={_('Received in the last 30 days')}>
          <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {d.totals.map(t => (
              <div key={t.provider}>
                <dt className="text-sm text-muted-foreground">{name(t.provider)}</dt>
                <dd className="font-semibold">{money(t.total)}</dd>
                <dd className="text-xs text-muted-foreground">{_('${n} payments', { n: t.count })}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
      <Panel
        title={_('All payments')}
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="w-52">
              <Pick
                aria-label={_('Method')}
                value={method}
                onChange={setMethod}
                options={[['', _('Every method')], ...Object.entries(d.methods)]}
              />
            </div>
            <div className="w-60">
              <Text
                aria-label={_('Find a payment')}
                placeholder={_('Order number or transaction code')}
                value={find}
                onChange={setFind}
              />
            </div>
          </div>
        }
      >
        <List
          from={{ data: list }}
          empty={_('No payment yet.')}
          columns={[
            [_('Received'), p => <span className="whitespace-nowrap">{date(p.at, true)}</span>],
            [_('For'), p => <For p={p} />],
            [_('Amount'), p => <span className="whitespace-nowrap">{money(p.amount)}</span>],
            [_('Method'), p => name(p.provider)],
            [_('Transaction code'), p => <Reference p={p} />],
            [_('Note'), p => p.note]
          ]}
        />
      </Panel>
      {d.refunds.length > 0 && (
        <Panel
          title={_('Refunds')}
          note={
            sending
              ? _(
                  'A refund that is being sent is checked again every minute. Settle it yourself only after looking it up at the gateway.'
                )
              : undefined
          }
        >
          <List
            from={{ data: d.refunds }}
            columns={[
              [_('Time'), r => date(r.at, true)],
              [_('For'), r => <For p={r} />],
              [_('Amount'), r => money(r.amount)],
              [_('Method'), r => name(r.provider)],
              [_('Transaction code'), r => <span className="break-all">{r.ref}</span>],
              [
                _('Status'),
                r => (
                  <>
                    <Status value={r.status} />
                    {r.note && <span className="mt-1 block max-w-xs text-xs">{r.note}</span>}
                  </>
                )
              ],
              [
                '',
                r =>
                  r.status === 'sending' && (
                    <span className="flex flex-wrap gap-2">
                      {[
                        ['done', _('It was refunded')],
                        ['failed', _('It was not refunded')]
                      ].map(([result, label]) => (
                        <Action
                          key={result}
                          confirm={_('Did you see this at the gateway?')}
                          run={async () => {
                            await api('POST', `/saas/admin/refunds/${r.id}`, { result });
                            await from.reload();
                          }}
                        >
                          {label}
                        </Action>
                      ))}
                    </span>
                  )
              ]
            ]}
          />
        </Panel>
      )}
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
