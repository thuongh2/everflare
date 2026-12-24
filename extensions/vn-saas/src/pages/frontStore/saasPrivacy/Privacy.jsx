import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { requestKind, requestState, RequestForm } from '../../../ui/request.js';
import { Action, api, date, Panel, StorePage, useLoad } from '../../../ui/kit.js';

const purposes = () => [
  ['marketing', _('Marketing messages'), _('Offers and news by email or phone.')],
  ['analytics', _('Usage statistics'), _('Helps us improve the store.')]
];

export default function Privacy({ version }) {
  const POLICY = version ?? 'none';
  const mine = useLoad('/privacy/requests/mine');
  const consents = useLoad('/privacy/consents');
  const [requested, setRequested] = React.useState(null);
  const of = purpose => consents.data?.find(c => c.purpose === purpose);
  const save = (purpose, granted) => async () => {
    await api('POST', '/privacy/consents', { purpose, granted, policyVersion: POLICY });
    await consents.reload();
  };
  return (
    <StorePage active="privacy" title={_('Privacy')}>
      <Panel title={_('What you agree to')} note={_('You can change this at any time.')}>
        {consents.error && <p role="alert">{consents.error.message}</p>}
        <ul className="divide-y divide-border">
          {consents.data &&
            purposes().map(([id, name, note]) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                <div>
                  <p className="font-medium">{name}</p>
                  <p className="text-sm text-muted-foreground">
                    {note}{' '}
                    {of(id)
                      ? `${of(id).granted ? _('Agreed on') : _('Refused on')} ${date(of(id).at)}.`
                      : _('Not agreed.')}
                  </p>
                </div>
                {of(id)?.granted ? (
                  <Action run={save(id, false)} done={_('Consent withdrawn')}>
                    {_('Withdraw')}
                  </Action>
                ) : (
                  <Action run={save(id, true)} done={_('Thank you')}>
                    {_('Agree')}
                  </Action>
                )}
              </li>
            ))}
        </ul>
      </Panel>
      <Panel title={_('Your data')} note={_('A file with your account, addresses, orders and choices.')}>
        <Action
          run={async () => {
            const url = URL.createObjectURL(
              new Blob([JSON.stringify(await api('GET', '/privacy/export'), null, 2)], { type: 'application/json' })
            );
            Object.assign(document.createElement('a'), { href: url, download: 'my-data.json' }).click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
          }}
        >
          {_('Download my data')}
        </Action>
      </Panel>
      <Panel
        title={_('Other requests about your data')}
        note={_('Correct something you cannot change yourself, limit or object to how we use your data.')}
      >
        <RequestForm signedIn kinds={['correct', 'restrict', 'access', 'complaint']} onSent={mine.reload} />
        {mine.data?.length > 0 && (
          <ul className="mt-6 divide-y divide-border border-t border-border">
            {mine.data.map(r => (
              <li key={r.code} className="py-3 text-sm">
                <p>
                  <strong>{r.code}</strong> {requestKind(r.kind)}
                </p>
                <p className="text-muted-foreground">
                  {requestState(r.status)}. {_('Sent ${date}', { date: date(r.at) })}.{' '}
                  {!['done', 'refused'].includes(r.status) &&
                    _('We answer by ${date} at the latest.', { date: date(r.due) })}
                </p>
                {r.answer && <p className="whitespace-pre-line pt-1">{r.answer}</p>}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        title={_('Delete my account')}
        note={_(
          'We remove your account and contact details after checking the request. Order records are kept as long as the law requires. We do this within 20 days.'
        )}
      >
        <div className="flex flex-wrap gap-3">
          <Action
            confirm={_('Ask us to delete your account?')}
            run={async () => {
              await api('POST', '/privacy/deletion');
              setRequested(true);
            }}
            done={_('Request received')}
          >
            {_('Request deletion')}
          </Action>
          <Action
            variant="ghost"
            run={async () => {
              try {
                await api('DELETE', '/privacy/deletion');
              } catch (e) {
                throw e.code === 'NOT_FOUND' ? new Error(_('There is no request to withdraw.')) : e;
              }
              setRequested(false);
            }}
            done={_('Request withdrawn')}
          >
            {_('Withdraw my request')}
          </Action>
        </div>
        {requested && (
          <p role="status" className="mt-3 text-sm">
            {_('We received your request.')}
          </p>
        )}
      </Panel>
    </StorePage>
  );
}

export const query = `query Query { version: vnTermsVersion }`;
export const layout = { areaId: 'content', sortOrder: 10 };
