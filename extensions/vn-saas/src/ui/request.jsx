import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api, Area, date, Field, Form, Pick, Text } from './kit.js';

const all = () => ({
  complaint: _('Complain about an order, product or service'),
  access: _('See or get a copy of my personal data'),
  correct: _('Correct my personal data'),
  restrict: _('Withdraw consent, limit or object to the use of my data'),
  delete: _('Delete my personal data'),
  report: _('Report goods or content that break the law')
});
export const requestKind = id => all()[id];
export const requestState = s =>
  ({ new: _('Received'), working: _('Being handled'), done: _('Done'), refused: _('Refused') })[s];

/** `signedIn`: name and email come from the account. */
export function RequestForm({ kinds = Object.keys(all()), signedIn, onSent }) {
  const [v, setV] = React.useState({ kind: kinds[0] });
  const [sent, setSent] = React.useState(null);
  const on = k => value => setV(o => ({ ...o, [k]: value }));
  if (sent)
    return (
      <div role="status" className="space-y-2">
        <p className="font-medium">{_('We received your request.')}</p>
        <p>
          {_('Code')}: <strong className="select-all">{sent.code}</strong>
        </p>
        <p>
          {_('We answer by ${date} at the latest.', { date: date(sent.due) })}{' '}
          {sent.mailed ? _('A receipt was sent to your email.') : _('Write down the code to look it up later.')}
        </p>
        <button
          type="button"
          className="underline"
          onClick={() => {
            setSent(null);
            setV({ kind: kinds[0] });
          }}
        >
          {_('Send another request')}
        </button>
      </div>
    );
  return (
    <Form
      submit={_('Send')}
      onSubmit={async () => {
        setSent(await api('POST', '/privacy/requests', v));
        onSent?.();
      }}
    >
      <Field label={_('What is it about?')}>
        <Pick value={v.kind} onChange={on('kind')} options={kinds.map(k => [k, all()[k]])} />
      </Field>
      {!signedIn && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={_('Full Name')}>
            <Text required maxLength="150" autoComplete="name" value={v.name} onChange={on('name')} />
          </Field>
          <Field label={_('Email')}>
            <Text required type="email" autoComplete="email" value={v.email} onChange={on('email')} />
          </Field>
        </div>
      )}
      {['complaint', 'report'].includes(v.kind) && (
        <Field label={_('Order number, if any')}>
          <Text maxLength="50" value={v.order} onChange={on('order')} />
        </Field>
      )}
      <Field label={_('Details')} hint={_('Do not send passwords, card numbers or photos of identity papers.')}>
        <Area required rows={6} maxLength="4000" value={v.body} onChange={on('body')} />
      </Field>
    </Form>
  );
}
