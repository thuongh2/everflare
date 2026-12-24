import { _ } from '@evershop/evershop/lib/locale/translate/_';
import { faFacebookF } from '@fortawesome/free-brands-svg-icons/faFacebookF';
import { faGoogle } from '@fortawesome/free-brands-svg-icons/faGoogle';
import React from 'react';
import { AgreeText } from './legal.js';

const icons = { google: faGoogle, facebook: faFacebookF };
const names = { google: 'Google', facebook: 'Facebook' };
const messages = () => ({
  exists: _(
    'This email already has an account. Sign in once the way you usually do, and the two will be linked. Forgot the password? Reset it below.'
  ),
  noemail: _(
    'Facebook did not share an email address, and an account needs one. Allow the email, or register with an email and password.'
  ),
  canceled: _('You did not finish signing in. Try again, or use your email.'),
  expired: _('That took too long. Please try again.'),
  disabled: _('This account is locked. Contact the store.'),
  failed: _('Signing in did not work. Try again, or use your email.')
});

/** Why the visitor was sent back here, above the sign-in form. */
export function SocialMessage() {
  const [why, setWhy] = React.useState(null);
  React.useEffect(() => setWhy(new URLSearchParams(window.location.search).get('social')), []);
  const message = Object.hasOwn(messages(), why ?? '') && messages()[why];
  return message ? (
    <p role="alert" className="mb-5 rounded-md bg-muted p-3 text-sm">
      {message}
    </p>
  ) : null;
}

/** Shown below the sign-in and sign-up forms. `providers` holds only what the store has set up. */
export function SocialButtons({ providers, terms }) {
  const [next, setNext] = React.useState('');
  React.useEffect(() => {
    const redirect = new URLSearchParams(window.location.search).get('redirect');
    if (redirect && !redirect.startsWith('/oauth/')) setNext(`?redirect=${encodeURIComponent(redirect)}`);
  }, []);
  if (!providers.length) return null;
  return (
    <div className="social-login mt-6">
      <p className="mb-3 flex items-center gap-3 text-sm text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {_('or')}
      </p>
      <div className="grid gap-2.5">
        {providers.map(p => {
          const [width, height, , , path] = icons[p].icon;
          return (
            <a
              key={p}
              href={`/oauth/${p}${next}`}
              rel="nofollow"
              className="flex h-11 items-center justify-center gap-2.5 rounded-md border border-border bg-background font-medium hover:bg-muted"
            >
              <svg viewBox={`0 0 ${width} ${height}`} width="18" height="18" fill="currentColor" aria-hidden="true">
                <path d={path} />
              </svg>
              {_('Continue with ${name}', { name: names[p] })}
            </a>
          );
        })}
      </div>
      {terms && (
        <p className="mt-3 text-sm text-muted-foreground">
          {_('A new account made with Google or Facebook means:')} <AgreeText />.
        </p>
      )}
    </div>
  );
}
