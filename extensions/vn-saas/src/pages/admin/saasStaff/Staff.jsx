import { Button } from '@evershop/evershop/components/common/ui/Button';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Field, Form, List, Panel, Pick, SettingPage, Status, Text, useLoad } from '../../../ui/kit.js';
import { builtInRoles, permText } from '../../../ui/perms.js';

const nameOf = r => (r.builtIn ? builtInRoles()[r.key][0] : r.name);

function Link({ made, close }) {
  return (
    <div className="space-y-3">
      <p role="status" className="font-semibold">
        {_('Send this link to ${email}. They choose their own password there.', { email: made.email })}
      </p>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-x-auto rounded-md bg-muted p-3 text-sm">{made.link}</pre>
        <Action done={_('Copied')} run={() => navigator.clipboard.writeText(made.link)}>
          {_('Copy link')}
        </Action>
      </div>
      <p className="text-sm text-muted-foreground">
        {_('It works once, for ${n} days. Anybody who has it can sign in as this person, so send it privately.', {
          n: String(made.days)
        })}
      </p>
      <Button type="button" variant="outline" onClick={close}>
        {_('Close')}
      </Button>
    </div>
  );
}

function Add({ roles, reload, setMade }) {
  const start = { name: '', email: '', role: 'viewer' };
  const [form, setForm] = React.useState(start);
  const set = key => value => setForm(f => ({ ...f, [key]: value }));
  return (
    <Form
      submit={_('Add staff')}
      onSubmit={async () => {
        setMade(await api('POST', '/saas/admin/users', form));
        setForm(start);
        await reload();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={_('Full name')}>
          <Text required maxLength={100} value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email">
          <Text required type="email" maxLength={255} value={form.email} onChange={set('email')} />
        </Field>
        <Field label={_('Role')}>
          <Pick value={form.role} onChange={set('role')} options={roles} />
        </Field>
      </div>
    </Form>
  );
}

function Role({ user, roles, reload }) {
  const [role, setRole] = React.useState(user.role);
  return (
    <span className="flex min-w-40 flex-wrap gap-2">
      <Pick aria-label={_('Role of ${email}', { email: user.email })} value={role} onChange={setRole} options={roles} />
      {role !== user.role && (
        <Action
          variant="default"
          done={_('Role changed')}
          run={async () => {
            await api('PUT', `/saas/admin/users/${user.id}/role`, { role });
            await reload();
          }}
        >
          {_('Save')}
        </Action>
      )}
    </span>
  );
}

/** Ticking a right also ticks what it needs; the server does the same. */
const NEEDS = {
  'orders.handle': ['orders.view', 'warehouse.view'],
  'orders.cancel': ['orders.view'],
  'stock.edit': ['warehouse.view'],
  'payments.edit': ['payments.view', 'orders.view'],
  'payments.refund': ['payments.view', 'orders.view'],
  'einvoices.edit': ['einvoices.view'],
  'products.edit': ['products.view'],
  'customers.edit': ['customers.view'],
  'subscriptions.edit': ['subscriptions.view']
};
function RoleForm({ start, close, reload }) {
  const [name, setName] = React.useState(start.name);
  const [perms, setPerms] = React.useState(start.perms);
  const flip = (p, on) =>
    setPerms(
      on ? [...new Set([...perms, p, ...(NEEDS[p] ?? [])])] : perms.filter(x => x !== p && !NEEDS[x]?.includes(p))
    );
  return (
    <Form
      submit={_('Save role')}
      done={_('Role saved')}
      onSubmit={async () => {
        await api('POST', '/saas/admin/roles', { key: start.key, name, perms });
        await reload();
        close();
      }}
    >
      <div className="max-w-sm">
        <Field label={_('Name of the role')}>
          <Text required maxLength={60} value={name} onChange={setName} />
        </Field>
      </div>
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {permText().map(([group, list]) => (
          <fieldset key={group}>
            <legend className="mb-2 text-sm font-semibold">{group}</legend>
            <div className="space-y-2">
              {list.map(([key, label, hint]) => (
                <label key={key} className="flex cursor-pointer items-start gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={perms.includes(key)}
                    onChange={e => flip(key, e.target.checked)}
                  />
                  <span>
                    {label}
                    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        {_(
          'Settings, payment keys, staff, API keys, workflows, data import and compliance are always for owners only.'
        )}
      </p>
      <Button type="button" variant="ghost" onClick={close}>
        {_('Cancel')}
      </Button>
    </Form>
  );
}

function Roles({ roles, reload }) {
  const [edit, setEdit] = React.useState(null);
  const words = Object.fromEntries(permText().flatMap(([, list]) => list.map(([key, label]) => [key, label])));
  if (edit)
    return (
      <Panel title={edit.key ? _('Change role') : _('New role')}>
        <RoleForm start={edit} close={() => setEdit(null)} reload={reload} />
      </Panel>
    );
  return (
    <Panel
      title={_('Roles')}
      note={_('A change applies at once to everybody who has the role.')}
      actions={
        <Button type="button" size="sm" variant="outline" onClick={() => setEdit({ name: '', perms: ['orders.view'] })}>
          {_('New role')}
        </Button>
      }
    >
      <List
        from={{ data: roles }}
        empty=""
        columns={[
          [_('Role'), r => <strong className="block min-w-28 font-medium">{nameOf(r)}</strong>],
          [
            _('Rights'),
            r => (
              <span className="text-sm text-muted-foreground">
                {r.builtIn
                  ? builtInRoles()[r.key][1]
                  : r.perms
                      .map(p => words[p])
                      .filter(Boolean)
                      .join(', ')}
              </span>
            )
          ],
          [
            '',
            r => (
              <span className="flex flex-wrap justify-end gap-2">
                {r.key !== 'owner' && (
                  <Action
                    variant="ghost"
                    run={async () =>
                      setEdit(r.builtIn ? { name: _('${name} (copy)', { name: nameOf(r) }), perms: r.perms } : r)
                    }
                  >
                    {r.builtIn ? _('Make a copy') : _('Change')}
                  </Action>
                )}
                {!r.builtIn && (
                  <Action
                    run={async () => {
                      await api('DELETE', `/saas/admin/roles/${r.key}`);
                      await reload();
                    }}
                    confirm={_('Delete the role ${name}?', { name: r.name })}
                  >
                    {_('Delete')}
                  </Action>
                )}
              </span>
            )
          ]
        ]}
      />
    </Panel>
  );
}

export default function Staff() {
  const info = useLoad('/saas/admin/users'),
    d = info.data;
  const [made, setMade] = React.useState(null);
  if (!d)
    return (
      <SettingPage title={_('Staff')}>
        <p role="status" className="text-sm">
          {info.error?.message ?? _('Loading…')}
        </p>
      </SettingPage>
    );
  const roles = d.roles.map(r => [r.key, nameOf(r)]);
  return (
    <SettingPage title={_('Staff')}>
      <Panel
        title={_('Add staff')}
        note={made ? undefined : _('You get a link to send. The person sees only the pages of their role.')}
      >
        {made ? (
          <Link made={made} close={() => setMade(null)} />
        ) : (
          <Add roles={roles} reload={info.reload} setMade={setMade} />
        )}
      </Panel>
      <Panel title={_('Staff')}>
        <List
          from={{ data: d.staff }}
          empty=""
          columns={[
            [
              _('Name'),
              u => (
                <>
                  {u.fullName}
                  {u.me && <span className="text-muted-foreground"> ({_('you')})</span>}
                  <br />
                  <span className="text-xs text-muted-foreground">{u.email}</span>
                  <span className="mt-1 block">
                    <Status value={!u.active ? 'locked' : u.waiting ? 'invited' : 'working'} />
                  </span>
                </>
              )
            ],
            [_('Role'), u => <Role key={u.role} user={u} roles={roles} reload={info.reload} />],
            [
              '',
              u => (
                <span className="flex flex-wrap justify-end gap-2">
                  {u.active && (
                    <Action
                      variant="ghost"
                      run={async () => {
                        setMade(await api('POST', `/saas/admin/users/${u.id}/link`));
                        window.scrollTo({ top: 0 });
                        document.querySelector('.main-content')?.scrollTo({ top: 0 });
                      }}
                    >
                      {u.waiting ? _('New link') : _('Link to reset password')}
                    </Action>
                  )}
                  {!u.me &&
                    (u.active ? (
                      <Action
                        done={_('Account locked')}
                        run={async () => {
                          await api('PUT', `/saas/admin/users/${u.id}/active`, { active: false });
                          await info.reload();
                        }}
                        confirm={_('Lock ${name}? They are signed out at once.', { name: u.fullName })}
                      >
                        {_('Lock')}
                      </Action>
                    ) : (
                      <Action
                        done={_('Account unlocked')}
                        run={async () => {
                          await api('PUT', `/saas/admin/users/${u.id}/active`, { active: true });
                          await info.reload();
                        }}
                      >
                        {_('Unlock')}
                      </Action>
                    ))}
                </span>
              )
            ]
          ]}
        />
      </Panel>
      <Roles roles={d.roles} reload={info.reload} />
    </SettingPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
