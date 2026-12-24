import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, AdminPage, api, Area, date, Field, Form, List, Num, Panel, Status, useLoad } from '../../../ui/kit.js';
import { requestState } from '../../../ui/request.js';

const Late = ({ due, late, children }) => (
  <span className={late ? 'font-semibold text-destructive' : ''}>
    {date(due, true)}
    {late && ` (${_('overdue')})`}
    {children}
  </span>
);
const past = d => new Date(d) < new Date();

function Request({ r, reload }) {
  const [act, setAct] = React.useState(null);
  const [v, setV] = React.useState({ answer: '', days: r.more });
  const closed = ['done', 'refused'].includes(r.status);
  const send = async () => {
    const out = await api('POST', `/saas/admin/requests/${r.id}`, {
      do: act,
      answer: v.answer,
      ...(act === 'extend' ? { days: v.days } : {})
    });
    setAct(null);
    await reload();
    return out;
  };
  return (
    <li className="space-y-2 py-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-medium">
            {r.code}. {r.label}
          </p>
          <p className="text-muted-foreground">
            {r.name},{' '}
            <a className="underline" href={`mailto:${r.email}?subject=${encodeURIComponent(r.code)}`}>
              {r.email}
            </a>
            {r.phone && `, ${r.phone}`}
            {r.order && `, ${_('Order')} ${r.order}`}.{' '}
            {r.member ? _('Signed in when sending') : _('Not signed in: check who this is before giving data')}
          </p>
        </div>
        <span className="font-medium">{requestState(r.status)}</span>
      </div>
      <p className="max-w-prose whitespace-pre-line">{r.body}</p>
      <p>
        {_('Sent ${date}', { date: date(r.at, true) })}.{' '}
        {closed ? (
          `${_('Closed')} ${date(r.closedAt, true)}, ${r.handledBy}`
        ) : (
          <>
            {!r.repliedAt && (
              <>
                {_('First reply by')} <Late due={r.replyDue} late={past(r.replyDue)} />.{' '}
              </>
            )}
            {_('Finish by')} <Late due={r.due} late={past(r.due)} />
          </>
        )}
      </p>
      {r.extendedWhy && (
        <p>
          {_('Extended')}: {r.extendedWhy}
        </p>
      )}
      {r.answer && (
        <p className="whitespace-pre-line">
          {_('Answer')}: {r.answer}
        </p>
      )}
      {!closed && !act && (
        <div className="flex flex-wrap gap-2 pt-1">
          <Action variant="default" run={async () => setAct('done')}>
            {_('Finish')}
          </Action>
          <Action run={async () => setAct('refused')}>{_('Refuse')}</Action>
          {r.more > 0 && (
            <Action variant="ghost" run={async () => setAct('extend')}>
              {_('Extend')}
            </Action>
          )}
          {!r.repliedAt && (
            <Action
              variant="ghost"
              run={async () => {
                await api('POST', `/saas/admin/requests/${r.id}`, { do: 'reply' });
                await reload();
              }}
            >
              {_('I have replied')}
            </Action>
          )}
        </div>
      )}
      {act && (
        <div className="rounded-md bg-muted/50 p-4">
          <Form
            submit={{ done: _('Finish'), refused: _('Refuse'), extend: _('Extend') }[act]}
            done={_('Saved')}
            onSubmit={send}
          >
            {act === 'extend' && (
              <Field label={_('More days (up to ${n}, one time only)', { n: String(r.more) })}>
                <Num required min="1" max={r.more} value={v.days} onChange={days => setV({ ...v, days })} />
              </Field>
            )}
            <Field
              label={act === 'done' ? _('What was done') : _('Reason')}
              hint={_('The customer sees this, and gets it by email when the email server is set up.')}
            >
              <Area required maxLength="4000" value={v.answer} onChange={answer => setV({ ...v, answer })} />
            </Field>
            <button type="button" className="text-sm underline" onClick={() => setAct(null)}>
              {_('Cancel')}
            </button>
          </Form>
        </div>
      )}
    </li>
  );
}
export default function Requests() {
  const list = useLoad('/saas/admin/requests');
  const deletions = useLoad('/saas/admin/deletions');
  return (
    <AdminPage title={_('Customer requests')}>
      <Panel
        title={_('Requests and complaints')}
        note={_('Sent from the store page /yeu-cau or from an account. The nearest deadline comes first.')}
      >
        {list.error && (
          <p role="alert" className="text-sm text-destructive">
            {list.error.message}
          </p>
        )}
        {list.data && !list.data.length && <p className="text-sm text-muted-foreground">{_('No request.')}</p>}
        <ul className="divide-y divide-border">
          {list.data?.map(r => (
            <Request key={r.id} r={r} reload={list.reload} />
          ))}
        </ul>
      </Panel>
      <div id="delete" />
      <Panel
        title={_('Requests to delete personal data')}
        note={_(
          'Deleting removes the account now. Orders keep the name and address until the retention period in Settings ends, then they are cleaned automatically.'
        )}
      >
        <List
          from={deletions}
          empty={_('No request.')}
          columns={[
            [_('Customer'), d => d.email ?? _('(deleted)')],
            [_('Requested'), d => date(d.requestedAt, true)],
            [_('Finish by'), d => d.status === 'pending' && <Late due={d.due} late={past(d.due)} />],
            [_('Status'), d => <Status value={d.status} />],
            [_('Processed'), d => date(d.processedAt, true)],
            [
              '',
              d =>
                d.status === 'pending' && (
                  <Action
                    confirm={_('This cannot be undone. Delete this customer?')}
                    done={_('Customer deleted')}
                    run={async () => {
                      await api('POST', `/saas/admin/deletions/${d.id}/process`);
                      deletions.reload();
                    }}
                  >
                    {_('Delete customer')}
                  </Action>
                )
            ]
          ]}
        />
      </Panel>
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
