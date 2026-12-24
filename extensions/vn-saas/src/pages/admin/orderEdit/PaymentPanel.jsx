import { Button } from '@evershop/evershop/components/common/ui/Button';
import { CardContent } from '@evershop/evershop/components/common/ui/Card';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, date, Form, money, Status, useLoad } from '../../../ui/kit.js';
import { HandFields, startHand } from '../../../ui/pay.js';

function Confirm({ id, d, close }) {
  const [v, set] = React.useState(() => startHand(d.total, d.method));
  return (
    <div className="rounded-lg border border-border p-4">
      <h3 className="mb-1 font-semibold">{_('Confirm the money for this order')}</h3>
      <p className="mb-4 text-sm text-muted-foreground">
        {_(
          'Only after you have seen the money yourself. Your name is written on the order, and the draft e-invoice is created.'
        )}
      </p>
      <Form
        submit={_('Confirm ${amount}', { amount: money(v.amount || 0) })}
        onSubmit={async () => {
          const { result } = await api('POST', `/saas/admin/orders/${id}/payment`, {
            ...v,
            accept: v.amount !== d.total
          });
          toast.success(
            result === 'gateway'
              ? _('The gateway already had this payment, so its own record was used.')
              : _('Payment recorded')
          );
          window.location.reload();
        }}
      >
        <HandFields v={v} set={set} methods={d.methods} total={d.total} />
      </Form>
      <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={close}>
        {_('Close')}
      </Button>
    </div>
  );
}

/** Under the order's total: what was paid and how, and confirming money by hand. */
export default function PaymentPanel({ order: { uuid } }) {
  const from = useLoad(`/saas/admin/orders/${uuid}/payment`);
  const [open, setOpen] = React.useState(false);
  const d = from.data;
  if (!d)
    return from.error ? (
      <CardContent>
        <p role="alert" className="text-sm">
          {from.error.message}
        </p>
      </CardContent>
    ) : null;
  const attempts = d.waiting ? d.links : [];
  if (!d.waiting && !d.payments.length && !d.refunds.length) return null;
  return (
    <CardContent>
      <div className="space-y-4 border-t border-border pt-4 text-sm">
        {d.payments.map(p => (
          <div key={p.id}>
            <p className="font-medium">
              {money(p.amount)}, {d.methods[p.provider] ?? p.provider}
              {p.status !== 'applied' && (
                <span className="ml-2">
                  <Status value={p.status === 'review' ? 'check' : 'resolved'} />
                </span>
              )}
            </p>
            <p className="break-all text-muted-foreground">
              {date(p.at, true)}, {_('code ${code}', { code: p.reference })}
              {p.manual && `, ${_('confirmed by ${who}', { who: p.by ?? '' })}`}
              {p.note && `. ${p.note}`}
            </p>
          </div>
        ))}
        {d.refunds.map(r => (
          <p key={r.id}>
            {_('Refund ${amount}', { amount: money(r.amount) })}{' '}
            <Status value={r.status === 'sending' ? 'sending' : r.status} />{' '}
            <span className="text-muted-foreground">{r.note}</span>
          </p>
        ))}
        {attempts.length > 0 && (
          <details>
            <summary className="cursor-pointer">{_('Payment attempts: ${n}', { n: attempts.length })}</summary>
            <ul className="mt-2 space-y-1 text-muted-foreground">
              {attempts.map(l => (
                <li key={l.id}>
                  {date(l.at, true)}, {d.methods[l.provider]}, <span className="break-all">{l.ref}</span>.{' '}
                  {l.note ?? (l.status === 'closed' ? _('Ended') : _('Waiting for the customer'))}
                </li>
              ))}
            </ul>
          </details>
        )}
        {d.waiting && !open && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setOpen(true)}>
              {_('Confirm the money was received')}
            </Button>
            {attempts.length > 0 && (
              <Action
                size="default"
                run={async () => {
                  const { paid } = await api('POST', `/saas/admin/orders/${uuid}/payment/check`);
                  if (paid) window.location.reload();
                  else {
                    toast.success(_('The gateway has no payment for this order yet.'));
                    await from.reload();
                  }
                }}
              >
                {_('Ask the gateway')}
              </Action>
            )}
            <Action
              size="default"
              variant="ghost"
              done={_('Link copied')}
              run={() => navigator.clipboard.writeText(d.payUrl)}
            >
              {_('Copy the payment link')}
            </Action>
          </div>
        )}
        {d.waiting && open && <Confirm id={uuid} d={d} close={() => setOpen(false)} />}
        {d.refundByHand && (
          <p className="text-muted-foreground">
            {_(
              'Refund only writes it down here: this payment cannot be sent back by the gateway. Transfer the money to the customer yourself first.'
            )}
          </p>
        )}
      </div>
    </CardContent>
  );
}
export const layout = { areaId: 'orderPaymentActions', sortOrder: 1 };
export const query = `query Query { order(uuid: getContextValue("orderId", null)) { uuid } }`;
