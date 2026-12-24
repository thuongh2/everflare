import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, SettingPage, api, Area, date, Field, List, Num, Panel, Pick, Text, useLoad } from '../../../ui/kit.js';
import { Clear, Part, Secret, source, useSettings } from '../../../ui/settings.js';
import { Suggest } from '../../../ui/suggest.js';

const Check = ({ value, onChange, label, hint }) => (
  <label className="flex items-start gap-2.5">
    <input type="checkbox" className="mt-1 size-4" checked={value} onChange={e => onChange(e.target.checked)} />
    <span>
      <span className="block text-sm font-medium">{label}</span>
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </span>
  </label>
);

export default function Ai() {
  const { config, error, version, saved } = useSettings();
  const info = useLoad('/saas/admin/ai/info');
  const models = React.useMemo(() => (info.data?.models ?? []).map(m => [m]), [info.data]);
  if (!config)
    return (
      <SettingPage title={_('AI assistant')}>
        <p role="status" className="text-sm">
          {error ? error.message : _('Loading…')}
        </p>
      </SettingPage>
    );
  const k = config.keys;
  const p = { config, saved };
  const used = { ...info, data: info.data?.usage ?? null };
  return (
    <SettingPage title={_('AI assistant')} key={version}>
      <Part
        {...p}
        title={_('AI model')}
        names={['aiProvider', 'aiModel', 'aiApiKey', 'aiBaseUrl']}
        note={_(
          'The model must support tool calling. Questions and the store data needed to answer them are sent to this provider.'
        )}
        extra={
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Action done={_('The model answers and can use tools')} run={() => api('POST', '/saas/admin/ai/test')}>
              {_('Test the model')}
            </Action>
            <Clear names={['aiApiKey']} saved={saved} />
          </div>
        }
      >
        {(v, on) => (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={_('Provider')}>
              <Pick
                value={v.aiProvider}
                onChange={on('aiProvider')}
                options={[
                  ['openrouter', 'OpenRouter'],
                  ['custom', _('Own server (OpenAI compatible)')]
                ]}
              />
            </Field>
            <Field
              label={_('Model')}
              hint={source(k.aiModel) ?? _('For example a model name from openrouter.ai/models')}
            >
              {v.aiProvider === 'openrouter' ? (
                <Suggest options={models} value={v.aiModel} onChange={on('aiModel')} />
              ) : (
                <Text value={v.aiModel} onChange={on('aiModel')} />
              )}
            </Field>
            <Field label="API key" hint={source(k.aiApiKey)}>
              <Secret info={k.aiApiKey} value={v.aiApiKey} onChange={on('aiApiKey')} />
            </Field>
            {v.aiProvider === 'custom' && (
              <Field
                label={_('Server address')}
                hint={_('Ends with /v1. A server on this computer: http://host.docker.internal:11434/v1')}
              >
                <Text value={v.aiBaseUrl} onChange={on('aiBaseUrl')} />
              </Field>
            )}
          </div>
        )}
      </Part>
      <Part
        {...p}
        title={_('Who can use it')}
        names={['aiAdminEnabled', 'aiShopEnabled', 'aiShopDailyLimit', 'aiShopNote']}
      >
        {(v, on) => (
          <>
            <Check
              value={v.aiAdminEnabled}
              onChange={on('aiAdminEnabled')}
              label={_('Staff, in the admin')}
              hint={_('It can do only what the role of the staff member allows.')}
            />
            <Check
              value={v.aiShopEnabled}
              onChange={on('aiShopEnabled')}
              label={_('Shoppers, in the shop')}
              hint={_('It finds shoes, helps with sizes and fills the cart. It cannot change the store.')}
            />
            <div className="max-w-xs">
              <Field
                label={_('Shopper messages per day')}
                hint={_('Stops the chat for the rest of the day, so a flood of messages cannot run up your bill.')}
              >
                <Num required max="100000" value={v.aiShopDailyLimit} onChange={on('aiShopDailyLimit')} />
              </Field>
            </div>
            <Field
              label={_('What shoppers should be told')}
              hint={_('Facts the assistant may use, for example opening hours or your phone number.')}
            >
              <Area maxLength={2000} value={v.aiShopNote} onChange={on('aiShopNote')} />
            </Field>
          </>
        )}
      </Part>
      <Panel title={_('Use in the last 30 days')}>
        <List
          from={used}
          rowKey={r => r.day + r.kind}
          empty={_('Nothing recorded yet.')}
          columns={[
            [_('Date'), r => date(r.day)],
            [_('Who'), r => (r.kind === 'admin' ? _('Staff') : _('Shoppers'))],
            [_('Messages'), r => r.messages],
            ['Token', r => r.tokens.toLocaleString('vi-VN')],
            [_('Cost (USD)'), r => (r.cost ? r.cost.toFixed(4) : '')]
          ]}
        />
      </Panel>
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
