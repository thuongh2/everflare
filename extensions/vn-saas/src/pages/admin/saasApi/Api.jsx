import { Button } from '@evershop/evershop/components/common/ui/Button';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import {
  Action,
  api,
  date,
  Field,
  Form,
  List,
  Panel,
  Pick,
  SettingPage,
  Status,
  Text,
  useLoad
} from '../../../ui/kit.js';

function NewKey({ scopes, reload }) {
  const [form, setForm] = React.useState({ name: '', days: '365', scopes: [] });
  const [made, setMade] = React.useState(null);
  const set = key => value => setForm(f => ({ ...f, [key]: value }));
  if (made)
    return (
      <div className="space-y-4">
        <p role="status" className="font-semibold">
          {_('Copy the key now. It is not shown again.')}
        </p>
        <div className="flex items-start gap-2">
          <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-3 text-sm">{made}</pre>
          <Action done={_('Copied')} run={() => navigator.clipboard.writeText(made)}>
            {_('Copy key')}
          </Action>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setMade(null);
            setForm({ name: '', days: '365', scopes: [] });
          }}
        >
          {_('I have copied it')}
        </Button>
      </div>
    );
  return (
    <Form
      submit={_('Create key')}
      onSubmit={async () => {
        const { key } = await api('POST', '/saas/admin/api-keys', { ...form, days: Number(form.days) });
        setMade(key);
        await reload();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('Name of the partner or software')}>
          <Text required maxLength={100} value={form.name} onChange={set('name')} placeholder="Phần mềm kế toán" />
        </Field>
        <Field label={_('Works for')}>
          <Pick
            value={form.days}
            onChange={set('days')}
            options={[
              ['30', _('30 days')],
              ['90', _('90 days')],
              ['365', _('1 year')],
              ['0', _('Until you revoke it')]
            ]}
          />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">{_('What it may do')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {scopes.map(s => (
            <label key={s.id} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={form.scopes.includes(s.id)}
                onChange={e =>
                  set('scopes')(e.target.checked ? [...form.scopes, s.id] : form.scopes.filter(x => x !== s.id))
                }
              />
              <span>
                {s.label}
                <span className="block text-xs text-muted-foreground">{s.id}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </Form>
  );
}

export default function Api() {
  const info = useLoad('/saas/admin/api-keys'),
    d = info.data;
  if (!d)
    return (
      <SettingPage title={_('API for partners')}>
        <p role="status" className="text-sm">
          {info.error?.message ?? _('Loading…')}
        </p>
      </SettingPage>
    );
  return (
    <SettingPage title={_('API for partners')}>
      <Panel
        title={_('New key')}
        note={_(
          'Anybody who has the key has its rights. Give each partner a key of its own, with as few rights as it needs.'
        )}
        actions={
          <a className="text-sm underline" href="/docs/api" target="_blank" rel="noreferrer">
            {_('Open the API docs')}
          </a>
        }
      >
        <NewKey scopes={d.scopes} reload={info.reload} />
      </Panel>
      <Panel title={_('Keys')}>
        <List
          from={{ data: d.keys }}
          empty={_('No key yet.')}
          columns={[
            [
              _('Name'),
              k => (
                <>
                  {k.name}
                  <br />
                  <span className="text-xs text-muted-foreground">
                    vnk_…{k.hint}, {k.createdBy}
                  </span>
                </>
              )
            ],
            [_('Rights'), k => <span className="text-xs">{k.scopes.join(', ')}</span>],
            [_('Last used'), k => (k.lastUsedAt ? date(k.lastUsedAt, true) : _('Never'))],
            [_('Ends'), k => (k.expiresAt ? date(k.expiresAt) : _('When revoked'))],
            [
              '',
              k => (
                <Action
                  run={async () => {
                    await api('DELETE', `/saas/admin/api-keys/${k.id}`);
                    await info.reload();
                  }}
                  confirm={_('Revoke ${name}? It stops working at once.', { name: k.name })}
                >
                  {_('Revoke')}
                </Action>
              )
            ]
          ]}
        />
      </Panel>
      <Panel
        title={_('Latest changes and refused calls')}
        note={_('Reads that went well are not listed. Kept for 90 days.')}
        actions={
          <Action variant="ghost" run={info.reload}>
            {_('Refresh')}
          </Action>
        }
      >
        <List
          from={{ data: d.calls }}
          empty={_('Nothing recorded yet.')}
          columns={[
            [_('Time'), c => <span className="whitespace-nowrap">{date(c.at, true)}</span>],
            [_('Key'), c => <span className="block min-w-28">{c.name}</span>],
            [
              _('Call'),
              c => (
                <span className="text-xs">
                  {c.method} {c.path}
                </span>
              )
            ],
            [
              _('Status'),
              c => (
                <>
                  <Status value={c.status < 400 ? 'done' : 'failed'} />
                  {c.code && <span className="mt-1 block text-xs">{c.code}</span>}
                </>
              )
            ],
            ['IP', c => c.ip]
          ]}
        />
      </Panel>
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
