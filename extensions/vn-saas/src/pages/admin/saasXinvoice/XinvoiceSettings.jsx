import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Field, Pick, SettingPage, Text } from '../../../ui/kit.js';
import { Clear, Part, Secret, source, useSettings } from '../../../ui/settings.js';

export default function XinvoiceSettings() {
  const { config, error, version, saved } = useSettings();
  if (!config)
    return (
      <SettingPage title={_('E-invoices')}>
        <p role="status" className="text-sm">
          {error ? error.message : _('Loading…')}
        </p>
      </SettingPage>
    );
  const k = config.keys;
  const p = { config, saved };
  const xinvoice = [
    'xinvoiceAppId',
    'xinvoiceAppSecret',
    'xinvoiceSeries',
    'xinvoiceUrl',
    'einvoiceMode',
    'orderVatRate'
  ];
  return (
    <SettingPage title={_('E-invoices')} key={version}>
      <Part
        {...p}
        title={_('Xinvoice (e-invoices)')}
        names={xinvoice}
        note={_('Creates an e-invoice draft after each paid order and subscription.')}
        extra={
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Action done={_('Xinvoice accepted the keys')} run={() => api('POST', '/saas/admin/xinvoice/test')}>
              {_('Test the connection')}
            </Action>
            <Clear names={xinvoice.slice(0, 4)} saved={saved} />
          </div>
        }
      >
        {(v, on) => (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="App ID" hint={source(k.xinvoiceAppId)}>
                <Text value={v.xinvoiceAppId} onChange={on('xinvoiceAppId')} />
              </Field>
              <Field label="App Secret" hint={source(k.xinvoiceAppSecret)}>
                <Secret info={k.xinvoiceAppSecret} value={v.xinvoiceAppSecret} onChange={on('xinvoiceAppSecret')} />
              </Field>
              <Field label={_('Invoice series')} hint={_('For example 1C26TAA')}>
                <Text maxLength={7} value={v.xinvoiceSeries} onChange={on('xinvoiceSeries')} />
              </Field>
              <Field
                label={_('Server address')}
                hint={_('Empty = the real Xinvoice. For the test server: http://xinvoice-mock:4010')}
              >
                <Text value={v.xinvoiceUrl} onChange={on('xinvoiceUrl')} />
              </Field>
              <Field label={_('After payment')}>
                <Pick
                  value={v.einvoiceMode}
                  onChange={on('einvoiceMode')}
                  options={[
                    ['draft', _('Create a draft for me to review')],
                    ['issue', _('Issue at once, without review')]
                  ]}
                />
              </Field>
              <Field
                label={_('VAT rate for products without a tax class')}
                hint={_('Prices are taken as already including VAT. You can change it on each draft.')}
              >
                <Pick
                  value={v.orderVatRate}
                  onChange={on('orderVatRate')}
                  options={[
                    ['', _('Ask me on each draft')],
                    ['10%', '10%'],
                    ['8%', '8%'],
                    ['5%', '5%'],
                    ['0%', '0%'],
                    ['KCT', _('Not subject to VAT')],
                    ['KKKNT', _('Not declared')]
                  ]}
                />
              </Field>
            </div>
            {v.einvoiceMode === 'issue' && (
              <p role="alert" className="text-sm text-destructive">
                {_(
                  'Issued invoices are legal documents and go to the tax authority. Use this only after your accountant has checked the drafts.'
                )}
              </p>
            )}
          </>
        )}
      </Part>
    </SettingPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
