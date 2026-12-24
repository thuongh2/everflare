import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api } from '../../../ui/kit.js';

/** The token is in the part after #, which browsers never send to a server, so it stays out of logs. */
export default function Invite() {
  const [token, setToken] = React.useState(undefined);
  React.useEffect(() => {
    const fromLink = window.location.hash.slice(1);
    if (fromLink) {
      window.sessionStorage.setItem('saas-invite', fromLink);
      window.history.replaceState(null, '', window.location.pathname);
    }
    setToken(fromLink || window.sessionStorage.getItem('saas-invite'));
  }, []);
  return (
    <div className="mx-auto max-w-md space-y-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">{_('Join an organization')}</h1>
      {token === null && <p>{_('This link is not complete. Open it again from your message.')}</p>}
      {token && (
        <>
          <p>{_('Accept the invitation with the account that has the invited email address.')}</p>
          <Action
            size="default"
            variant="default"
            run={async () => {
              try {
                await api('POST', '/saas/invites/accept', { token });
              } catch (e) {
                if (e.code !== 'LOGIN_REQUIRED') throw e;
                window.location.href = '/account/login?redirect=/organization-invite';
                return;
              }
              window.sessionStorage.removeItem('saas-invite');
              window.location.href = '/account/organization';
            }}
          >
            {_('Accept invitation')}
          </Action>
        </>
      )}
    </div>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
