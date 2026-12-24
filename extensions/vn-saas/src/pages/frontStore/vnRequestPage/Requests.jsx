import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api, date, Field, Form, Panel, Text } from '../../../ui/kit.js';
import { requestKind, requestState, RequestForm } from '../../../ui/request.js';

export default function Requests() {
  const [v, setV] = React.useState({});
  const [found, setFound] = React.useState(null);
  const on = k => value => setV(o => ({ ...o, [k]: value }));
  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 py-10">
      <h1 className="text-3xl font-semibold">{_('Requests and complaints')}</h1>
      <Panel>
        <RequestForm />
      </Panel>
      <Panel title={_('Look up a request')}>
        <Form
          submit={_('Look up')}
          onSubmit={async () => {
            setFound(null);
            setFound(await api('POST', '/privacy/requests/track', v));
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={_('Code')}>
              <Text required placeholder="YC-" value={v.code} onChange={on('code')} />
            </Field>
            <Field label={_('Email')}>
              <Text required type="email" value={v.email} onChange={on('email')} />
            </Field>
          </div>
        </Form>
        {found && (
          <dl role="status" className="mt-5 space-y-1 border-t border-border pt-4 text-sm">
            <div>{requestKind(found.kind)}</div>
            <div>
              <strong>{requestState(found.status)}</strong>. {_('Sent ${date}', { date: date(found.at) })}.{' '}
              {!['done', 'refused'].includes(found.status) &&
                _('We answer by ${date} at the latest.', { date: date(found.due) })}
            </div>
            {found.answer && <div className="whitespace-pre-line pt-2">{found.answer}</div>}
          </dl>
        )}
      </Panel>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
