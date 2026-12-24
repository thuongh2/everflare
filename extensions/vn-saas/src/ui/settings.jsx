import { Button } from '@evershop/evershop/components/common/ui/Button';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Form, Panel, Text, useLoad } from './kit.js';

const SECRETS = [
  'payosApiKey',
  'payosChecksumKey',
  'xinvoiceAppSecret',
  'aiApiKey',
  'telegramToken',
  'zaloToken',
  'googleClientSecret',
  'facebookAppSecret',
  'momoAccessKey',
  'momoSecretKey',
  'zalopayKey1',
  'zalopayKey2',
  'vnpaySecret',
  'smtpPassword'
];

/** Loads the settings once. `version` changes after each save, so forms restart from what was stored. */
export function useSettings() {
  const loaded = useLoad('/saas/admin/settings');
  const [saved, setSaved] = React.useState(null);
  const [version, setVersion] = React.useState(0);
  return {
    config: saved ?? loaded.data,
    error: loaded.error,
    version,
    saved: data => {
      setSaved(data);
      setVersion(n => n + 1);
    }
  };
}

/** A secret shows only its last characters. Leaving it empty keeps the saved one. */
export const Secret = ({ info, value, onChange }) => (
  <Text
    type="password"
    autoComplete="new-password"
    value={value}
    onChange={onChange}
    placeholder={info.from === 'none' ? '' : `•••• ${info.hint}`}
  />
);
export const source = info =>
  info.from === 'env'
    ? _('Now read from the .env file. Saving here replaces it.')
    : info.from === 'admin'
      ? _('Saved here.')
      : undefined;

/** One group of settings. `inForm`: the page around it is already a <form>, so this group saves with its own button. */
export function Part({ title, note, names, config, saved, submit = _('Save'), inForm, extra, children }) {
  const start = k => (SECRETS.includes(k) ? '' : config.keys[k] ? config.keys[k].value : config[k]);
  const [v, setV] = React.useState(() => Object.fromEntries(names.map(k => [k, start(k)])));
  const [busy, setBusy] = React.useState(false);
  const on = k => value => setV(old => ({ ...old, [k]: value }));
  const save = async () => {
    // Send only what changed, so untouched values keep coming from .env.
    const change = Object.fromEntries(names.filter(k => v[k] !== start(k)).map(k => [k, v[k]]));
    if (Object.keys(change).length) saved(await api('PUT', '/saas/admin/settings', change));
  };
  const saveHere = async () => {
    setBusy(true);
    try {
      await save();
      toast.success(_('Settings saved'));
    } catch (e) {
      toast.error(e.message);
    }
    setBusy(false);
  };
  const fields = children(v, on);
  return (
    <Panel title={title} note={note}>
      {inForm ? (
        <div
          className="space-y-4"
          onKeyDown={e => {
            if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
              e.preventDefault();
              saveHere();
            }
          }}
        >
          {fields}
          <Button type="button" isLoading={busy} onClick={saveHere}>
            {submit}
          </Button>
        </div>
      ) : (
        <Form submit={submit} done={_('Settings saved')} onSubmit={save}>
          {fields}
        </Form>
      )}
      {extra}
    </Panel>
  );
}

export const Clear = ({ names, saved }) => (
  <Action
    variant="ghost"
    confirm={_('Remove these keys from the admin?')}
    done={_('Keys removed')}
    run={async () => saved(await api('PUT', '/saas/admin/settings', Object.fromEntries(names.map(k => [k, '']))))}
  >
    {_('Remove saved keys')}
  </Action>
);
