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
import { RolePicker, roleText } from '../../../ui/mcp.js';

const Code = ({ children }) => (
  <div className="flex items-start gap-2">
    <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-3 text-sm">{children}</pre>
    <Action done={_('Copied')} run={() => navigator.clipboard.writeText(children)}>
      {_('Copy command')}
    </Action>
  </div>
);

function Approvals({ list, reload }) {
  if (!list.length) return null;
  return (
    <Panel
      title={_('Waiting for your approval')}
      note={_('An AI asked for these. Nothing happens until you agree. Requests are dropped after 24 hours.')}
    >
      <ul className="space-y-4">
        {list.map(a => (
          <li key={a.id} className="rounded-lg border border-border p-4">
            <p className="whitespace-pre-line font-semibold">{a.body}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {a.connection}, {a.email}, {date(a.at, true)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {a.allowed ? (
                <Action
                  size="default"
                  variant="default"
                  done={_('Done')}
                  run={async () => {
                    try {
                      await api('POST', `/saas/admin/mcp/approvals/${a.id}`, { approve: true });
                    } finally {
                      await reload();
                    }
                  }}
                >
                  {_('Yes, do it')}
                </Action>
              ) : (
                <span className="text-sm">{_('Your account may not do this. Ask an owner.')}</span>
              )}
              <Action
                size="default"
                run={async () => {
                  await api('POST', `/saas/admin/mcp/approvals/${a.id}`, { approve: false });
                  await reload();
                }}
              >
                {_('Do not do it')}
              </Action>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function NewKey({ roles, url, reload }) {
  const [form, setForm] = React.useState({ name: '', role: 'viewer', days: '90' });
  const [made, setMade] = React.useState(null);
  const set = key => value => setForm(f => ({ ...f, [key]: value }));
  if (made)
    return (
      <div className="space-y-4">
        <p role="status" className="font-semibold">
          {_('Copy the key now. It is not shown again.')}
        </p>
        <Code>{made}</Code>
        <p className="text-sm">Claude Code</p>
        <Code>{`claude mcp add --transport http cua-hang ${url} --header "Authorization: Bearer ${made}"`}</Code>
        <p className="text-sm">Codex</p>
        <Code>{`export CUA_HANG_KEY="${made}"\ncodex mcp add cua-hang --url ${url} --bearer-token-env-var CUA_HANG_KEY`}</Code>
        <Button type="button" variant="outline" onClick={() => setMade(null)}>
          {_('I have copied it')}
        </Button>
      </div>
    );
  return (
    <Form
      submit={_('Create key')}
      onSubmit={async () => {
        const { key } = await api('POST', '/saas/admin/mcp/keys', { ...form, days: Number(form.days) });
        setMade(key);
        await reload();
      }}
    >
      <RolePicker roles={roles} value={form.role} onChange={set('role')} name="key-role" />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('Name of this connection')}>
          <Text
            required
            maxLength={100}
            value={form.name}
            onChange={set('name')}
            placeholder="Codex trên máy của Lan"
          />
        </Field>
        <Field label={_('Works for')}>
          <Pick
            value={form.days}
            onChange={set('days')}
            options={[
              ['30', _('30 days')],
              ['90', _('90 days')],
              ['365', _('1 year')]
            ]}
          />
        </Field>
      </div>
    </Form>
  );
}

export default function Mcp() {
  const info = useLoad('/saas/admin/mcp');
  const d = info.data;
  if (!d)
    return (
      <SettingPage title={_('AI connections')}>
        <p role="status" className="text-sm">
          {info.error?.message ?? _('Loading…')}
        </p>
      </SettingPage>
    );
  const names = roleText();
  return (
    <SettingPage title={_('AI connections')}>
      <Approvals list={d.approvals} reload={info.reload} />
      <Panel
        title={_('Let AI apps work with the store')}
        note={_(
          'Claude, Codex and other apps that speak MCP can look things up and do work here, within the role you give them.'
        )}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Status value={d.enabled ? 'active' : 'paused'} />
          {d.owner ? (
            <Action
              size="default"
              variant={d.enabled ? 'outline' : 'default'}
              run={async () => {
                await api('PUT', '/saas/admin/settings', { mcpEnabled: !d.enabled });
                await info.reload();
              }}
            >
              {d.enabled ? _('Switch off') : _('Switch on')}
            </Action>
          ) : (
            !d.enabled && <span className="text-sm">{_('Ask an owner to switch this on.')}</span>
          )}
        </div>
      </Panel>
      {d.enabled && (
        <>
          <Panel
            title={_('Connect by signing in')}
            note={_('The app opens this admin, you sign in and choose what it may do.')}
          >
            <div className="space-y-4 text-sm">
              <div className="space-y-2">
                <p className="font-semibold">{_('Address of the store')}</p>
                <Code>{d.url}</Code>
              </div>
              <div className="space-y-2">
                <p className="font-semibold">Claude (web, desktop, mobile)</p>
                <p>{_('Open Settings, Connectors, Add custom connector, and paste the address above.')}</p>
                {!d.url.startsWith('https://') && (
                  <p className="rounded-md bg-muted p-3">
                    {_(
                      'Claude on the web cannot reach this address. It needs https:// and a public domain. Claude Code and Codex on this computer work now.'
                    )}
                  </p>
                )}
              </div>
              <div className="space-y-2">
                <p className="font-semibold">Claude Code</p>
                <Code>{`claude mcp add --transport http cua-hang ${d.url}\nclaude mcp login cua-hang`}</Code>
              </div>
              <div className="space-y-2">
                <p className="font-semibold">Codex</p>
                <Code>{`codex mcp add cua-hang --url ${d.url}`}</Code>
              </div>
            </div>
          </Panel>
          <Panel
            title={_('Connect with a key')}
            note={_('For servers and scripts that cannot open a browser. Anybody who has the key has its rights.')}
          >
            <NewKey roles={d.roles} url={d.url} reload={info.reload} />
          </Panel>
        </>
      )}
      <Panel title={_('Connections')} note={d.owner ? _('You see the connections of all staff.') : undefined}>
        <List
          from={{ data: d.connections }}
          empty={_('No connection yet.')}
          columns={[
            [
              _('Name'),
              c => (
                <>
                  {c.name}
                  <br />
                  <span className="text-xs text-muted-foreground">{c.email}</span>
                </>
              )
            ],
            [_('What the AI may do'), c => names[c.role]?.[0] ?? _('The same as my role')],
            [_('Signed in with'), c => (c.kind === 'key' ? `${_('Key')} …${c.hint}` : _('Sign-in'))],
            [_('Last used'), c => (c.lastUsedAt ? date(c.lastUsedAt, true) : _('Never'))],
            [_('Ends'), c => date(c.expiresAt)],
            [
              '',
              c => (
                <Action
                  run={async () => {
                    await api('DELETE', `/saas/admin/mcp/connections/${c.id}`);
                    await info.reload();
                  }}
                  confirm={_('Disconnect ${name}? It stops working at once.', { name: c.name })}
                >
                  {_('Disconnect')}
                </Action>
              )
            ]
          ]}
        />
      </Panel>
      <Panel
        title={_('Latest work by AI')}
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
            [_('Time'), r => <span className="whitespace-nowrap">{date(r.at, true)}</span>],
            [_('Connection'), r => r.connection],
            [_('Work'), r => r.label],
            [
              _('Status'),
              r => (
                <>
                  <Status value={r.outcome} />
                  {r.error && <span className="mt-1 block max-w-xs text-xs">{r.error}</span>}
                </>
              )
            ]
          ]}
        />
      </Panel>
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
