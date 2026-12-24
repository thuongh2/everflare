import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api, Field, Num, Pick, Text } from './kit.js';

const nowVn = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16);
/** What staff fill in when they confirm money themselves. */
export const startHand = (total, method = 'bank_transfer') => ({
  method,
  amount: total,
  reference: '',
  paidAt: nowVn(),
  note: ''
});
export function HandFields({ v, set, methods, total }) {
  const on = k => value => set({ ...v, [k]: value });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('The money came through')}>
          <Pick value={v.method} onChange={on('method')} options={Object.entries(methods)} />
        </Field>
        <Field label={_('Amount received (₫)')}>
          <Num required min="1" value={v.amount} onChange={on('amount')} />
        </Field>
        <Field
          label={v.method === 'cod' ? _('Receipt number, if any') : _('Transaction code')}
          hint={
            v.method === 'cod'
              ? undefined
              : _("Copy it from the bank statement or the gateway's own admin page. Each code counts once.")
          }
        >
          <Text required={v.method !== 'cod'} maxLength={90} value={v.reference} onChange={on('reference')} />
        </Field>
        <Field label={_('Received at')}>
          <Text type="datetime-local" required value={v.paidAt} onChange={on('paidAt')} />
        </Field>
      </div>
      <Field label={_('Note')}>
        <Text
          maxLength={150}
          required={v.amount !== '' && v.amount !== total}
          value={v.note}
          onChange={on('note')}
          placeholder={v.amount !== '' && v.amount !== total ? _('Say why the amount differs from the total') : ''}
        />
      </Field>
    </div>
  );
}

/** Leaves the store for the gateway's page. */
export async function goPay(path, method) {
  const out = await api('POST', path, { method });
  window.location.href = out.paid ? window.location.href : out.url;
  // The page is about to change; keep the button busy until it does.
  await new Promise(r => {
    setTimeout(r, 8000);
  });
}
