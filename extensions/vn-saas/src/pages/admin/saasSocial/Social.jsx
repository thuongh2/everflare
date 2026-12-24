import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, Field, SettingPage, Text } from '../../../ui/kit.js';
import { Clear, Part, Secret, source, useSettings } from '../../../ui/settings.js';

function Provider({ p, title, id, secret, idLabel, secretLabel, path, base, steps }) {
  const k = p.config.keys;
  const on = k[id].from !== 'none' && k[secret].from !== 'none';
  const url = `${base}/oauth/${path}/callback`;
  return (
    <Part
      {...p}
      title={title}
      names={[id, secret]}
      note={
        on
          ? _('On. Customers see this button on the sign-in and sign-up pages.')
          : _('Off. It turns on when both boxes are filled in.')
      }
      extra={
        <div className="mt-4 border-t border-border pt-4">
          <Clear names={[id, secret]} saved={p.saved} />
        </div>
      }
    >
      {(v, set) => (
        <>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            {steps.map(s => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-64 flex-1">
              <Field label={_('Return address, to paste there')}>
                <Text readOnly value={url} onChange={() => {}} onFocus={e => e.target.select()} />
              </Field>
            </div>
            <Action size="default" done={_('Copied')} run={() => navigator.clipboard.writeText(url)}>
              {_('Copy address')}
            </Action>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={idLabel} hint={source(k[id])}>
              <Text value={v[id]} onChange={set(id)} />
            </Field>
            <Field label={secretLabel} hint={source(k[secret])}>
              <Secret info={k[secret]} value={v[secret]} onChange={set(secret)} />
            </Field>
          </div>
        </>
      )}
    </Part>
  );
}

export default function Social() {
  const { config, error, version, saved } = useSettings();
  if (!config)
    return (
      <SettingPage title={_('Google and Facebook login')}>
        <p role="status" className="text-sm">
          {error ? error.message : _('Loading…')}
        </p>
      </SettingPage>
    );
  const p = { config, saved };
  const base = config.baseUrl;
  return (
    <SettingPage title={_('Google and Facebook login')} key={version}>
      {!base.startsWith('https://') && (
        <p className="rounded-md bg-muted p-3 text-sm">
          {_(
            'The store address is ${url}. For real customers it must start with https://. Set EVERSHOP_HOME_URL in the .env file.',
            { url: base }
          )}
        </p>
      )}
      <Provider
        p={p}
        title="Google"
        id="googleClientId"
        secret="googleClientSecret"
        idLabel="Client ID"
        secretLabel="Client secret"
        path="google"
        base={base}
        steps={[
          _('Open console.cloud.google.com, Google Auth Platform, and create a client of type "Web application".'),
          _('Paste the return address below into "Authorized redirect URIs".'),
          _('Copy the client ID and secret here. Publish the app so that everyone can use it.')
        ]}
      />
      <Provider
        p={p}
        title="Facebook"
        id="facebookAppId"
        secret="facebookAppSecret"
        idLabel="App ID"
        secretLabel="App secret"
        path="facebook"
        base={base}
        steps={[
          _('Open developers.facebook.com, create an app and add Facebook Login.'),
          _('Paste the return address below into "Valid OAuth Redirect URIs".'),
          _('Allow the email permission, copy the app ID and secret here, then switch the app to Live.')
        ]}
      />
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
