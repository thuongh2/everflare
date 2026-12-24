import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Button } from '@evershop/evershop/components/common/ui/Button';
import {
  Action,
  AdminPage,
  api,
  Field,
  Form,
  List,
  money,
  Num,
  Panel,
  Pick,
  Status,
  Text,
  useLoad
} from '../../../ui/kit.js';

const blank = {
  code: '',
  name: '',
  price: '',
  interval: 'month',
  trialDays: 0,
  vatRate: '',
  active: true,
  features: [{ key: 'seats', type: 'limit', limit: 3 }]
};
const describe = f =>
  f.type === 'boolean'
    ? f.label || f.key
    : `${f.label || f.key}: ${f.limit === null ? _('unlimited') : f.limit.toLocaleString('vi-VN')}${f.overageUnitPrice !== null ? ` (+${money(f.overageUnitPrice)})` : ''}`;

function Features({ value, onChange }) {
  const set = (i, change) => onChange(value.map((f, n) => (n === i ? { ...f, ...change } : f)));
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{_('What the plan includes')}</legend>
      <p className="text-xs text-muted-foreground">
        {_('The key is the name your app uses, for example api_calls. The key "seats" limits members automatically.')}
      </p>
      {value.map((f, i) => (
        <div key={i} className="grid items-start gap-3 rounded-md border border-border p-3 sm:grid-cols-6">
          <Field label={_('Key')}>
            <Text value={f.key} required maxLength={50} onChange={key => set(i, { key })} />
          </Field>
          <Field label={_('Name customers see')}>
            <Text value={f.label} maxLength={100} onChange={label => set(i, { label })} />
          </Field>
          <Field label={_('Type')}>
            <Pick
              value={f.type}
              onChange={type => set(i, { type })}
              options={[
                ['boolean', _('On / off')],
                ['limit', _('Limit')],
                ['metered', _('Counted usage')]
              ]}
            />
          </Field>
          {f.type !== 'boolean' && (
            <Field label={_('Limit')} hint={_('Empty = unlimited')}>
              <Num value={f.limit} onChange={limit => set(i, { limit })} />
            </Field>
          )}
          {f.type === 'metered' && (
            <Field label={_('Price per extra unit (₫)')} hint={_('Empty = stop at the limit')}>
              <Num step="any" value={f.overageUnitPrice} onChange={overageUnitPrice => set(i, { overageUnitPrice })} />
            </Field>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-self-start sm:mt-6"
            onClick={() => onChange(value.filter((x, n) => n !== i))}
          >
            {_('Remove')}
          </Button>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...value, { key: '', type: 'boolean' }])}
      >
        {_('Add a feature')}
      </Button>
    </fieldset>
  );
}

const clean = p => ({
  ...p,
  features: p.features.map(f => ({
    key: f.key.trim(),
    type: f.type,
    ...(f.label?.trim() ? { label: f.label.trim() } : {}),
    ...(f.type !== 'boolean' && f.limit !== '' && f.limit != null ? { limit: f.limit } : {}),
    ...(f.type === 'metered' && f.overageUnitPrice !== '' && f.overageUnitPrice != null
      ? { overageUnitPrice: f.overageUnitPrice }
      : {})
  }))
});

function Editor({ plan, isNew, close, saved }) {
  const [p, setP] = React.useState(plan);
  const on = key => value => setP({ ...p, [key]: value });
  return (
    <Panel
      title={isNew ? _('New plan') : _('Edit ${name}', { name: plan.name })}
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={close}>
          {_('Close')}
        </Button>
      }
      note={
        isNew
          ? undefined
          : _(
              'A new price applies to new subscribers only. Changes to what the plan includes apply to everyone at once.'
            )
      }
    >
      <Form
        submit={_('Save plan')}
        done={_('Plan saved')}
        onSubmit={async () => {
          await api('PUT', '/saas/admin/plans', clean(p));
          saved();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={_('Name')}>
            <Text required maxLength={200} value={p.name} onChange={on('name')} />
          </Field>
          <Field label={_('Code')} hint={_('a-z, 0-9 and -. Cannot be changed later.')}>
            <Text
              required
              pattern="[a-z0-9\-]+"
              maxLength={50}
              disabled={!isNew}
              value={p.code}
              onChange={on('code')}
            />
          </Field>
          <Field label={_('Billing')}>
            <Pick
              disabled={!isNew}
              value={p.interval}
              onChange={on('interval')}
              options={[
                ['month', _('Every month')],
                ['year', _('Every year')]
              ]}
            />
          </Field>
          <Field label={_('Price before VAT (₫)')}>
            <Num required value={p.price} onChange={on('price')} />
          </Field>
          <Field label={_('VAT')} hint={_('Ask your accountant which rate applies.')}>
            <Pick
              required
              value={p.vatRate}
              onChange={on('vatRate')}
              options={[
                ['', _('Choose…')],
                ['0%', '0%'],
                ['5%', '5%'],
                ['8%', '8%'],
                ['10%', '10%'],
                ['KCT', _('KCT (not taxable)')],
                ['KKKNT', _('KKKNT (not declared)')]
              ]}
            />
          </Field>
          <Field label={_('Free trial (days)')}>
            <Num required max={365} value={p.trialDays} onChange={on('trialDays')} />
          </Field>
        </div>
        <Features value={p.features} onChange={on('features')} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={p.active} onChange={e => on('active')(e.target.checked)} />
          {_('Show on the pricing page and accept new subscribers')}
        </label>
      </Form>
    </Panel>
  );
}

export default function Plans() {
  const plans = useLoad('/saas/admin/plans');
  const [edit, setEdit] = React.useState(null);
  const open = (plan, isNew) => setEdit({ plan, isNew, id: Date.now() });
  return (
    <AdminPage title={_('Plans')}>
      {edit && (
        <Editor
          key={edit.id}
          plan={edit.plan}
          isNew={edit.isNew}
          close={() => setEdit(null)}
          saved={() => {
            setEdit(null);
            plans.reload();
          }}
        />
      )}
      <Panel
        title={_('All plans')}
        note={_('Customers see active plans at /pricing.')}
        actions={
          <Button type="button" onClick={() => open(blank, true)}>
            {_('New plan')}
          </Button>
        }
      >
        <List
          from={plans}
          rowKey={p => p.code}
          empty={_('No plan yet. Create the first one to open the pricing page.')}
          columns={[
            [
              _('Plan'),
              p => (
                <>
                  <strong className="font-medium">{p.name}</strong>
                  <br />
                  <code className="text-xs">{p.code}</code>
                </>
              )
            ],
            [
              _('Price'),
              p => (
                <>
                  {money(p.price)} / {p.interval === 'year' ? _('year') : _('month')}
                  <br />
                  <span className="text-xs text-muted-foreground">
                    VAT {p.vatRate}
                    {p.trialDays ? `, ${_('${n} trial days', { n: String(p.trialDays) })}` : ''}
                  </span>
                </>
              )
            ],
            [
              _('Includes'),
              p => (
                <ul>
                  {p.features.map(f => (
                    <li key={f.key}>{describe(f)}</li>
                  ))}
                </ul>
              )
            ],
            [_('Subscribers'), p => p.subscribers],
            [_('Status'), p => <Status value={p.active ? 'active' : 'hidden'} />],
            [
              '',
              p => (
                <span className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => open(p, false)}>
                    {_('Edit')}
                  </Button>
                  <Action
                    done={p.active ? _('Plan hidden') : _('Plan active')}
                    run={async () => {
                      await api('PUT', '/saas/admin/plans', clean({ ...p, active: !p.active }));
                      await plans.reload();
                    }}
                  >
                    {p.active ? _('Hide') : _('Activate')}
                  </Action>
                </span>
              )
            ]
          ]}
        />
      </Panel>
    </AdminPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
