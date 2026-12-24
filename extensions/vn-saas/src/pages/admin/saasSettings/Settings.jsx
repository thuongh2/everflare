import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Field, Num, SettingPage } from '../../../ui/kit.js';
import { Part, useSettings } from '../../../ui/settings.js';

export default function Settings() {
  const { config, error, version, saved } = useSettings();
  if (!config)
    return (
      <SettingPage title={_('Subscriptions and data')}>
        <p role="status" className="text-sm">
          {error ? error.message : _('Loading…')}
        </p>
      </SettingPage>
    );
  const p = { config, saved };
  return (
    <SettingPage title={_('Subscriptions and data')} key={version}>
      <Part
        {...p}
        title={_('Billing rules')}
        names={['renewalLeadDays', 'graceDays', 'usageDueDays', 'incompleteDays', 'seatsWithoutPlan']}
      >
        {(v, on) => (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={_('Create the renewal invoice (days before)')}>
              <Num required max="60" value={v.renewalLeadDays} onChange={on('renewalLeadDays')} />
            </Field>
            <Field label={_('Grace period (days)')} hint={_('Access continues this long after an invoice is due.')}>
              <Num required max="90" value={v.graceDays} onChange={on('graceDays')} />
            </Field>
            <Field label={_('Time to pay for extra usage (days)')}>
              <Num required max="90" value={v.usageDueDays} onChange={on('usageDueDays')} />
            </Field>
            <Field label={_('Time to make the first payment (days)')}>
              <Num required min="1" max="30" value={v.incompleteDays} onChange={on('incompleteDays')} />
            </Field>
            <Field label={_('Members allowed without a plan')}>
              <Num required min="1" value={v.seatsWithoutPlan} onChange={on('seatsWithoutPlan')} />
            </Field>
          </div>
        )}
      </Part>
      <Part {...p} title={_('Personal data')} names={['orderRetentionYears', 'loginLogMonths', 'complaintDays']}>
        {(v, on) => (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={_('Keep names on orders (years)')}
              hint={_(
                'After a customer asks for deletion. The law wants at least 3 years. Ask your accountant how long you must keep them.'
              )}
            >
              <Num required min="3" max="30" value={v.orderRetentionYears} onChange={on('orderRetentionYears')} />
            </Field>
            <Field label={_('Keep the sign-in log (months)')} hint={_('At least 12.')}>
              <Num required min="12" max="60" value={v.loginLogMonths} onChange={on('loginLogMonths')} />
            </Field>
            <Field
              label={_('Time to settle a complaint (days)')}
              hint={_('Shown to customers in the complaint policy.')}
            >
              <Num required min="1" max="30" value={v.complaintDays} onChange={on('complaintDays')} />
            </Field>
          </div>
        )}
      </Part>
    </SettingPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
