import { Button } from '@evershop/evershop/components/common/ui/Button';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { AdminPage, Field, Panel, Text } from '../../../ui/kit.js';
import { RolePicker } from '../../../ui/mcp.js';

const problems = () => ({
  CONNECT_EXPIRED: _('This request has expired. Start again from the AI app.'),
  MCP_OFF: _('AI connections are switched off.'),
  ROLE_TOO_HIGH: _('You cannot give more rights than you have.')
});
async function ask(options) {
  const response = await fetch(`${window.location.pathname}/data`, options);
  const out = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(problems()[out.error?.code] ?? _('Something went wrong'));
  return out.data;
}

/** Where a person lets an AI app in, or not. */
export default function Connect() {
  const [data, setData] = React.useState(null);
  const [role, setRole] = React.useState('viewer');
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    document.cookie = 'vn_mcp_return=; path=/admin; max-age=0';
    ask().then(
      d => {
        setData(d);
        setName(d.app);
      },
      e => setError(e.message)
    );
  }, []);
  const answer = async approve => {
    setBusy(true);
    setError(null);
    try {
      window.location.href = (
        await ask({
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ approve, role, name })
        })
      ).next;
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };
  return (
    <AdminPage title={_('Connect an AI app')}>
      <div className="max-w-2xl">
        {!data ? (
          <p role={error ? 'alert' : 'status'}>{error ?? _('Loading…')}</p>
        ) : (
          <Panel title={_('Let ${app} work with the store?', { app: data.app })}>
            <form
              className="space-y-5"
              onSubmit={e => {
                e.preventDefault();
                answer(true);
              }}
            >
              <p className="text-sm">
                {data.sendsTo
                  ? _('Access goes to ${place}. Agree only if you just started this yourself and know that place.', {
                      place: data.sendsTo
                    })
                  : _('Access goes to an app on this computer. Agree only if you just started this yourself.')}
              </p>
              <RolePicker roles={data.roles} value={role} onChange={setRole} name="mcp-role" />
              <div className="max-w-sm">
                <Field
                  label={_('Name of this connection')}
                  hint={_('Shown in the log and in the list of connections.')}
                >
                  <Text required maxLength={100} value={name} onChange={setName} />
                </Field>
              </div>
              <p className="text-sm text-muted-foreground">
                {_(
                  'It acts as ${email}. Taking money, canceling, refunding, e-invoices and very large changes still wait for a click in the admin. Order data it reads goes to the provider of that AI.',
                  { email: data.email }
                )}
              </p>
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <Button type="submit" disabled={busy}>
                  {_('Let it in')}
                </Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => answer(false)}>
                  {_('Do not allow')}
                </Button>
              </div>
            </form>
          </Panel>
        )}
      </div>
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
