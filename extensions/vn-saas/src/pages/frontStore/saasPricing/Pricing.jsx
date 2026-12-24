import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Field, Form, money, Pick, Text, useLoad } from '../../../ui/kit.js';

const line = f =>
  f.type === 'boolean'
    ? (f.label ?? f.key)
    : `${f.limit === null ? _('Unlimited') : f.limit.toLocaleString('vi-VN')} ${f.label ? f.label.toLowerCase() : f.key === 'seats' ? _('members') : f.key}`;
const go = () => {
  window.location.href = '/account/organization';
};

function Choose({ plan, orgs, close }) {
  const [name, setName] = React.useState('');
  const [org, setOrg] = React.useState(orgs[0]?.id ?? 'new');
  return (
    <section className="mx-auto max-w-lg rounded-lg border border-border p-6">
      <h2 className="mb-4 text-lg font-semibold">{_('Start with ${name}', { name: plan.name })}</h2>
      <Form
        submit={_('Continue')}
        onSubmit={async () => {
          const id = org === 'new' ? (await api('POST', '/saas/organizations', { name })).id : org;
          const sub = await api('GET', `/saas/organizations/${id}/subscription`);
          const live = sub.subscription && sub.subscription.status !== 'canceled';
          await api(live ? 'PATCH' : 'POST', `/saas/organizations/${id}/subscription`, { plan: plan.code });
          window.localStorage?.setItem('saas-org', id);
          go();
        }}
      >
        {orgs.length > 0 && (
          <Field label={_('Organization')}>
            <Pick
              value={org}
              onChange={setOrg}
              options={[...orgs.map(o => [o.id, o.name]), ['new', _('Create a new organization')]]}
            />
          </Field>
        )}
        {org === 'new' && (
          <Field label={_('Name of your company or team')}>
            <Text required maxLength={200} value={name} onChange={setName} />
          </Field>
        )}
      </Form>
      <button type="button" className="mt-3 text-sm underline" onClick={close}>
        {_('Back to plans')}
      </button>
    </section>
  );
}

export default function Pricing() {
  const plans = useLoad('/saas/plans');
  const [chosen, setChosen] = React.useState(null);
  const [yearly, setYearly] = React.useState(false);
  React.useEffect(() => {
    setYearly(new URLSearchParams(window.location.search).has('year'));
  }, []);
  // Free plans belong to both sides. The switch shows only when there are paid plans of both kinds.
  const both = ['month', 'year'].every(i => plans.data?.some(p => p.price && p.interval === i));
  const shown = plans.data?.filter(p => !both || !p.price || (p.interval === 'year') === yearly);
  const choose = async plan => {
    let orgs;
    try {
      orgs = await api('GET', '/saas/organizations');
    } catch (e) {
      if (e.code !== 'LOGIN_REQUIRED') throw e;
      window.location.href = `/account/login?redirect=${encodeURIComponent(`/pricing?plan=${plan.code}`)}`;
      return;
    }
    setChosen({ plan, orgs: orgs.filter(o => o.role !== 'member') });
  };
  React.useEffect(() => {
    const plan = plans.data?.find(p => p.code === new URLSearchParams(window.location.search).get('plan'));
    if (plan) choose(plan).catch(() => {});
  }, [plans.data]);
  return (
    <div className="mx-auto max-w-5xl space-y-8 py-12">
      <h1 className="text-center text-3xl font-semibold">{_('Choose your plan')}</h1>
      {plans.error && (
        <p role="alert" className="text-center">
          {plans.error.message}
        </p>
      )}
      {plans.data?.length === 0 && (
        <p className="text-center text-muted-foreground">{_('No plan is available yet.')}</p>
      )}
      {chosen ? (
        <Choose {...chosen} close={() => setChosen(null)} />
      ) : (
        <>
          {both && (
            <div className="pricing-switch flex justify-center gap-2" role="group" aria-label={_('Billing')}>
              {[
                [false, _('Every month')],
                [true, _('Every year')]
              ].map(([v, l]) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={yearly === v}
                  className={`cursor-pointer rounded-md border px-4 py-2 text-sm font-medium ${yearly === v ? 'border-primary bg-primary text-primary-foreground' : 'border-border'}`}
                  onClick={() => setYearly(v)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap justify-center gap-6">
            {shown?.map(p => (
              <article
                key={p.code}
                className="pricing-card flex w-full max-w-xs flex-col rounded-lg border border-border p-6"
              >
                <h2 className="text-lg font-semibold">{p.name}</h2>
                <p className="mt-3 text-2xl font-semibold">{p.price ? money(p.price) : _('Free')}</p>
                <p className="text-sm text-muted-foreground">
                  {p.price
                    ? `${p.interval === 'year' ? _('per year') : _('per month')}${p.vatRate.endsWith('%') && p.vatRate !== '0%' ? `, ${_('plus ${rate} VAT', { rate: p.vatRate })}` : ''}`
                    : ' '}
                </p>
                <ul className="my-5 flex-1 space-y-2 text-sm">
                  {p.features.map(f => (
                    <li key={f.key}>{line(f)}</li>
                  ))}
                </ul>
                <Action size="default" variant="default" run={() => choose(p)}>
                  {p.trialDays ? _('Try free for ${n} days', { n: String(p.trialDays) }) : _('Choose')}
                </Action>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
