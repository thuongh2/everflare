import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, List, Panel, Pick, SettingPage, useLoad } from '../../../ui/kit.js';

const roles = () => [
  ['owner', _('Owner: everything')],
  ['accountant', _('Accountant: payments, refunds, e-invoices')],
  ['warehouse', _('Warehouse: confirm, pick, pack, ship, stock')],
  ['support', _('Support: shipments, deletion list')],
  ['viewer', _('Viewer: read only')]
];
function Role({ user, saved }) {
  const [role, setRole] = React.useState(user.role);
  return (
    <span className="flex min-w-72 gap-2">
      <Pick
        aria-label={_('Role of ${email}', { email: user.email })}
        value={role}
        onChange={setRole}
        options={roles()}
      />
      {role !== user.role && (
        <Action
          variant="default"
          done={_('Role changed')}
          run={async () => {
            await api('PUT', `/saas/admin/users/${user.id}/role`, { role });
            saved();
          }}
        >
          {_('Save')}
        </Action>
      )}
    </span>
  );
}

export default function Staff() {
  const admins = useLoad('/saas/admin/users');
  return (
    <SettingPage title={_('Staff')}>
      <Panel
        title={_('Admin roles')}
        note={_('A role limits what an admin can change. Every admin can still open the admin pages and read them.')}
      >
        <List
          from={admins}
          empty=""
          columns={[
            [
              _('Admin'),
              u => (
                <>
                  {u.fullName}
                  <br />
                  <span className="text-xs text-muted-foreground">{u.email}</span>
                </>
              )
            ],
            [_('Role'), u => <Role key={u.role} user={u} saved={admins.reload} />]
          ]}
        />
      </Panel>
    </SettingPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
