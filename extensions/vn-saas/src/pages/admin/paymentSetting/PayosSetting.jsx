import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Area, Field, Num, Pick, Text } from '../../../ui/kit.js';
import { Clear, Part, Secret, source, useSettings } from '../../../ui/settings.js';

const Tick = ({ value, onChange, children }) => (
  <label className="flex items-center gap-2 text-sm">
    <input type="checkbox" checked={value === true} onChange={e => onChange(e.target.checked)} />
    {children}
  </label>
);

/** One gateway: where it is offered, test or live, its keys, and a button that tries the keys. */
function Gateway({ p, code, name, note, fields, live, liveNote, address, extra, saved }) {
  const k = p.config.keys;
  const names = [...(live ? [`${code}Live`] : []), ...fields.map(([key]) => key), `${code}Orders`, `${code}Plans`];
  const keyNames = fields.map(([key]) => key);
  const ready = fields.filter(([, , o]) => !o?.liveOnly).every(([key]) => k[key].from !== 'none');
  return (
    <Part
      {...p}
      title={name}
      names={names}
      submit={_('Save ${name}', { name })}
      note={note}
      extra={
        <div className="mt-4 space-y-3 border-t border-border pt-4">
          {address && <p className="text-xs text-muted-foreground">{address}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Action
              disabled={!ready}
              done={_('${name} accepted the keys', { name })}
              run={() => api('POST', `/saas/admin/pay/${code}/test`)}
            >
              {_('Test the saved keys')}
            </Action>
            {extra}
            <Clear names={keyNames} saved={saved} />
          </div>
        </div>
      }
    >
      {(v, on) => (
        <div className="space-y-4">
          {live && (
            <Field label={_('Environment')} hint={v[`${code}Live`] === true ? liveNote : undefined}>
              <Pick
                value={v[`${code}Live`] === true ? 'live' : 'test'}
                onChange={x => on(`${code}Live`)(x === 'live')}
                options={[
                  ['test', _('Test (sandbox), no real money')],
                  ['live', _('Live, real money')]
                ]}
              />
            </Field>
          )}
          {fields
            .filter(([, , o]) => !o?.liveOnly || v[`${code}Live`] === true)
            .map(([key, label, o]) => (
              <Field key={key} label={label} hint={source(k[key])}>
                {o?.secret ? (
                  <Secret info={k[key]} value={v[key]} onChange={on(key)} />
                ) : (
                  <Text value={v[key]} onChange={on(key)} placeholder={o?.placeholder} />
                )}
              </Field>
            ))}
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm font-medium">{_('Use it for')}</legend>
            <Tick value={v[`${code}Orders`]} onChange={on(`${code}Orders`)}>
              {_('Orders in the store')}
            </Tick>
            <Tick value={v[`${code}Plans`]} onChange={on(`${code}Plans`)}>
              {_('Subscription plans')}
            </Tick>
          </fieldset>
        </div>
      )}
    </Part>
  );
}

/** Settings > Payments. That page is one big form, so each part here saves with its own button. */
export default function PaymentsSetting() {
  const { config, error, version, saved } = useSettings();
  if (!config)
    return (
      <p role="status" className="text-sm">
        {error ? error.message : _('Loading…')}
      </p>
    );
  const p = { config, saved, inForm: true };
  const secret = { secret: true };
  return (
    <div className="grid gap-5" key={version}>
      <Gateway
        p={p}
        saved={saved}
        code="payos"
        name="payOS"
        fields={[
          ['payosClientId', 'Client ID'],
          ['payosApiKey', 'API Key', secret],
          ['payosChecksumKey', 'Checksum Key', secret]
        ]}
        note={_(
          'Customers scan a VietQR code with any banking app; the money goes straight to your account. Find the three keys in your payment channel on my.payos.vn. payOS cannot send refunds.'
        )}
        address={_(
          'Connect the webhook once after saving the keys. The store address must be public and start with https://.'
        )}
        extra={
          <Action
            done={_('payOS will now report payments to this store')}
            run={() => api('POST', '/saas/admin/payos/webhook')}
          >
            {_('Connect the payOS webhook')}
          </Action>
        }
      />
      <Gateway
        p={p}
        saved={saved}
        code="vnpay"
        name="VNPay"
        live
        liveNote={_('Copy both addresses from the letter VNPay sends when your contract goes live.')}
        fields={[
          ['vnpayTmnCode', 'Terminal ID (vnp_TmnCode)'],
          ['vnpaySecret', 'Hash Secret (vnp_HashSecret)', secret],
          ['vnpayPayUrl', _('Live payment address'), { liveOnly: true, placeholder: 'https://…/vpcpay.html' }],
          [
            'vnpayApiUrl',
            _('Live query and refund address'),
            { liveOnly: true, placeholder: 'https://…/api/transaction' }
          ]
        ]}
        note={_('ATM cards, international cards and bank app QR. Orders from 5,000 ₫.')}
        address={_('Give VNPay this IPN address: ${url}', { url: `${config.baseUrl}/api/saas/pay/ipn/vnpay` })}
      />
      <Gateway
        p={p}
        saved={saved}
        code="momo"
        name="MoMo"
        live
        fields={[
          ['momoPartnerCode', 'Partner Code'],
          ['momoAccessKey', 'Access Key', secret],
          ['momoSecretKey', 'Secret Key', secret]
        ]}
        note={_('The MoMo wallet, from 1,000 ₫ to 50,000,000 ₫.')}
        address={_('The store tells MoMo by itself where to report payments.')}
      />
      <Gateway
        p={p}
        saved={saved}
        code="zalopay"
        name="ZaloPay"
        live
        fields={[
          ['zalopayAppId', 'App ID'],
          ['zalopayKey1', 'Key 1', secret],
          ['zalopayKey2', 'Key 2', secret]
        ]}
        note={_('The ZaloPay wallet and the methods ZaloPay switched on for your contract.')}
        address={_('The store tells ZaloPay by itself where to report payments.')}
      />
      <Part
        {...p}
        title={_('Bank transfer')}
        names={['bankInstructions', 'bankOrders']}
        submit={_('Save bank transfer')}
        note={_('Customers transfer by themselves, and staff confirm each payment on the order.')}
      >
        {(v, on) => (
          <div className="space-y-4">
            <Field label={_('Bank, account number, account name')}>
              <Area maxLength={2000} value={v.bankInstructions} onChange={on('bankInstructions')} />
            </Field>
            <Tick value={v.bankOrders} onChange={on('bankOrders')}>
              {_('Offer it at checkout')}
            </Tick>
          </div>
        )}
      </Part>
      <Part
        {...p}
        title={_('Unpaid online orders')}
        names={['payHoldMinutes']}
        submit={_('Save')}
        note={_(
          'The goods stay reserved this long. After that the order is canceled and goes back to stock, but only when no gateway could still send money for it.'
        )}
      >
        {(v, on) => (
          <div className="max-w-48">
            <Field label={_('Minutes')}>
              <Num min="20" max="10080" value={v.payHoldMinutes} onChange={on('payHoldMinutes')} />
            </Field>
          </div>
        )}
      </Part>
    </div>
  );
}

export const layout = { areaId: 'paymentSetting', sortOrder: 5 };
