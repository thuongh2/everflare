import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api, Field, Form, Text } from '../../../ui/kit.js';

/** The token is in the part after #, which browsers never send to a server, so it stays out of logs. It is kept only in this page. */
export default function StaffInvite() {
  const [token, setToken] = React.useState(undefined);
  const [password, setPassword] = React.useState('');
  const [again, setAgain] = React.useState('');
  const [email, setEmail] = React.useState(null);
  React.useEffect(() => {
    setToken(window.location.hash.slice(1) || null);
    window.history.replaceState(null, '', window.location.pathname);
  }, []);
  return (
    <div className="mx-auto max-w-sm space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">{_('Choose your password')}</h1>
      {token === null && <p>{_('This link is not complete. Open it again from your message.')}</p>}
      {email && (
        <>
          <p role="status">{_('Your password is set. Sign in with ${email}.', { email })}</p>
          <p>
            <a className="underline underline-offset-4" href="/admin/login">
              {_('Go to the admin sign-in')}
            </a>
          </p>
        </>
      )}
      {token && !email && (
        <Form
          submit={_('Save password')}
          onSubmit={async () => {
            if (password !== again) throw new Error(_('The two passwords are not the same.'));
            setEmail((await api('POST', '/saas/staff/join', { token, password })).email);
          }}
        >
          <Field label={_('New password')} hint={_('At least 12 characters')}>
            <Text
              required
              type="password"
              autoComplete="new-password"
              minLength={12}
              maxLength={72}
              value={password}
              onChange={setPassword}
            />
          </Field>
          <Field label={_('Type it again')}>
            <Text required type="password" autoComplete="new-password" value={again} onChange={setAgain} />
          </Field>
        </Form>
      )}
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
