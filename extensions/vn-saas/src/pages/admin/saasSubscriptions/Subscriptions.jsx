import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Button } from '@evershop/evershop/components/common/ui/Button';
import { Action, AdminPage, api, date, Form, List, money, Panel, Status, Text, useLoad } from '../../../ui/kit.js';
import { HandFields, startHand } from '../../../ui/pay.js';

function RecordPayment({ invoice, methods, close, saved }) {
  const [v, set] = React.useState(() => startHand(invoice.total));
  return (
    <Panel
      title={_('Confirm the money from ${name}', { name: invoice.organization })}
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          {_('Close')}
        </Button>
      }
      note={_(
        'Only after you have seen the money yourself. The amount must match the invoice exactly, or it goes to "Payments to check".'
      )}
    >
      <Form
        submit={_('Record payment')}
        onSubmit={async () => {
          const { result } = await api('POST', `/saas/admin/invoices/${invoice.id}/payments`, v);
          saved();
          if (!['applied', 'gateway'].includes(result))
            throw new Error(
              result === 'duplicate'
                ? _('This transaction code was already recorded.')
                : _('Saved under "Payments to check". The invoice is still unpaid.')
            );
        }}
        done={_('Invoice paid')}
      >
        <HandFields v={v} set={set} methods={methods} total={invoice.total} />
      </Form>
    </Panel>
  );
}

export default function Subscriptions() {
  const customers = useLoad('/saas/admin/subscriptions');
  const invoices = useLoad('/saas/admin/invoices');
  const pay = useLoad('/saas/admin/payments');
  const [paying, setPaying] = React.useState(null);
  const [find, setFind] = React.useState('');
  const reload = () => {
    customers.reload();
    invoices.reload();
    pay.reload();
  };
  const match = customers.data && {
    ...customers,
    data: customers.data.filter(c =>
      `${c.name} ${c.owner} ${c.taxCode ?? ''}`.toLowerCase().includes(find.trim().toLowerCase())
    )
  };
  return (
    <AdminPage title={_('Subscriptions and invoices')}>
      {paying && (
        <RecordPayment
          key={paying.id}
          invoice={paying}
          methods={pay.data?.methods ?? {}}
          close={() => setPaying(null)}
          saved={() => {
            setPaying(null);
            reload();
          }}
        />
      )}
      {pay.data?.review.length > 0 && (
        <p className="text-sm">
          <a className="underline" href="/admin/saas/payments">
            {_('Payments to check')}: {pay.data.review.length}
          </a>
        </p>
      )}
      <Panel
        title={_('Customers')}
        actions={
          <div className="w-64">
            <Text
              aria-label={_('Find a customer')}
              placeholder={_('Find a name, email or tax code')}
              value={find}
              onChange={setFind}
            />
          </div>
        }
      >
        <List
          from={match ?? customers}
          empty={
            find ? _('No customer matches.') : _('No organization yet. Customers create one when they choose a plan.')
          }
          columns={[
            [
              _('Organization'),
              c => (
                <>
                  <strong className="font-medium">{c.name}</strong>
                  <br />
                  <span className="text-xs text-muted-foreground">
                    {c.owner}
                    {c.taxCode ? `, MST ${c.taxCode}` : ''}
                  </span>
                </>
              )
            ],
            [_('Plan'), c => c.plan ?? _('None')],
            [_('Status'), c => c.status && <Status value={c.status} />],
            [
              _('Period ends'),
              c =>
                c.status &&
                c.status !== 'canceled' && (
                  <>
                    {date(c.periodEnd)}
                    {c.cancelAtPeriodEnd && (
                      <>
                        <br />
                        <span className="text-xs text-muted-foreground">{_('Will not renew')}</span>
                      </>
                    )}
                  </>
                )
            ],
            [_('Members'), c => c.members],
            [_('Unpaid'), c => (c.owed ? money(c.owed) : '')],
            [
              '',
              c =>
                c.status &&
                c.status !== 'canceled' && (
                  <Action
                    variant="ghost"
                    confirm={_('Access ends now. Continue?')}
                    done={_('Subscription ended')}
                    run={async () => {
                      await api('POST', `/saas/admin/subscriptions/${c.id}/cancel`);
                      reload();
                    }}
                  >
                    {_('End now')}
                  </Action>
                )
            ]
          ]}
        />
      </Panel>
      <Panel title={_('Invoices')} note={_('Unpaid first.')}>
        <List
          from={invoices}
          empty={_('No invoice yet.')}
          columns={[
            [_('Organization'), i => i.organization],
            [_('For'), i => i.lines.map(l => l.description).join(', ')],
            [_('Total with VAT'), i => money(i.total)],
            [_('Due'), i => date(i.dueAt)],
            [_('Status'), i => <Status value={i.status} />],
            [
              '',
              i =>
                i.status === 'open' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setPaying(i);
                      window.scrollTo({ top: 0 });
                    }}
                  >
                    {_('Record payment')}
                  </Button>
                )
            ]
          ]}
        />
      </Panel>
    </AdminPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
