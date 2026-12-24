import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Button } from '@evershop/evershop/components/common/ui/Button';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { goPay } from '../../../ui/pay.js';
import {
  Action,
  api,
  date,
  Field,
  Form,
  List,
  money,
  Panel,
  Pick,
  Status,
  StorePage,
  Text,
  useLoad
} from '../../../ui/kit.js';

function Usage({ access }) {
  return (
    <ul className="space-y-4">
      {Object.entries(access.features).map(([key, f]) => (
        <li key={key} className="text-sm">
          <div className="flex justify-between gap-4">
            <span className="font-medium">{f.label ?? (key === 'seats' ? _('Members') : key)}</span>
            <span>
              {f.type === 'boolean'
                ? _('Included')
                : `${f.used !== undefined ? `${f.used.toLocaleString('vi-VN')} / ` : ''}${f.limit === null ? _('Unlimited') : f.limit.toLocaleString('vi-VN')}`}
            </span>
          </div>
          {f.used !== undefined && f.limit > 0 && (
            <div className="mt-1 h-2 overflow-hidden rounded bg-muted">
              <div
                className={`h-full ${f.used > f.limit ? 'bg-destructive' : 'bg-primary'}`}
                style={{ width: `${Math.min(100, (f.used / f.limit) * 100)}%` }}
              />
            </div>
          )}
          {f.overageUnitPrice != null && f.used > f.limit && (
            <p className="mt-1 text-xs text-muted-foreground">
              {_('${n} over the limit, ${price} each, billed after this period', {
                n: (f.used - f.limit).toLocaleString('vi-VN'),
                price: money(f.overageUnitPrice)
              })}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Plan({ base, manager, sub, access, plans, reload }) {
  const s = sub.data?.subscription;
  const live = s && s.status !== 'canceled';
  const [plan, setPlan] = React.useState('');
  const call = (method, path, body) => async () => {
    await api(method, `${base}/subscription${path}`, body);
    setPlan('');
    reload();
  };
  if (sub.error && !sub.data) return <p role="alert">{sub.error.message}</p>;
  if (!sub.data) return <p className="text-sm text-muted-foreground">{_('Loading…')}</p>;
  if (!live)
    return (
      <Panel title={_('No active plan')}>
        <a className="underline" href="/pricing">
          {_('See plans')}
        </a>
      </Panel>
    );
  return (
    <Panel title={s.planName} actions={<Status value={s.status} />}>
      <p className="mb-4 text-sm">
        {s.status === 'incomplete'
          ? _('Pay the first invoice below to start.')
          : s.cancelAtPeriodEnd
            ? _('Ends on ${date}. It will not renew.', { date: date(s.periodEnd) })
            : s.status === 'past_due'
              ? _('An invoice is overdue. Pay it below to keep access.')
              : _('Current period ends on ${date}.', { date: date(s.periodEnd) })}
        {s.pendingPlan && ` ${_('Then the plan changes to ${plan}.', { plan: s.pendingPlanName })}`}
      </p>
      {access.data?.access && <Usage access={access.data} />}
      {manager && (
        <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-border pt-5">
          {['active', 'trialing'].includes(s.status) && !s.cancelAtPeriodEnd && plans.data?.length > 1 && (
            <>
              <div className="w-56">
                <Field label={_('Change plan')}>
                  <Pick
                    value={plan}
                    onChange={setPlan}
                    options={[
                      ['', _('Choose…')],
                      ...plans.data
                        .filter(p => p.code !== s.plan || s.pendingPlan)
                        .map(p => [
                          p.code,
                          `${p.name}, ${money(p.price)} / ${p.interval === 'year' ? _('year') : _('month')}`
                        ])
                    ]}
                  />
                </Field>
              </div>
              <Action disabled={!plan} run={call('PATCH', '', { plan })} done={_('Plan change saved')}>
                {_('Change')}
              </Action>
            </>
          )}
          {s.status === 'trialing' && !s.cancelAtPeriodEnd && s.price > 0 && !sub.data.openInvoices.length && (
            <Action variant="default" run={call('POST', '/pay-now')} done={_('Invoice ready, choose how to pay below')}>
              {_('Pay now, keep the trial days')}
            </Action>
          )}
          {s.cancelAtPeriodEnd ? (
            <Action run={call('POST', '/resume')} done={_('The subscription continues')}>
              {_('Keep the subscription')}
            </Action>
          ) : (
            <Action
              variant="ghost"
              confirm={
                ['active', 'trialing'].includes(s.status)
                  ? _('You keep access until ${date}.', { date: date(s.periodEnd) })
                  : _('Access ends now.')
              }
              run={call('POST', '/cancel')}
              done={_('Subscription canceled')}
            >
              {_('Cancel subscription')}
            </Action>
          )}
        </div>
      )}
    </Panel>
  );
}

function Invoices({ base, invoices }) {
  const { methods = [], bankInstructions } = invoices.data ?? {};
  const waiting = invoices.data?.invoices.some(i => i.status === 'open');
  return (
    <Panel
      title={_('Invoices')}
      actions={
        waiting && (
          <Action variant="ghost" run={invoices.refresh}>
            {_('I have paid, check again')}
          </Action>
        )
      }
    >
      {waiting &&
        !methods.length &&
        (bankInstructions ? (
          <p className="mb-4 whitespace-pre-line rounded-md bg-muted p-3 text-sm">
            {bankInstructions}
            {'\n'}
            {_('Write the code under the invoice in the transfer note.')}
          </p>
        ) : (
          <p className="mb-4 text-sm">{_('Online payment is not available yet. Contact us to pay.')}</p>
        ))}
      <List
        from={{ ...invoices, data: invoices.data?.invoices.filter(i => i.status !== 'void') }}
        empty={_('No invoice yet.')}
        columns={[
          [
            _('For'),
            i => (
              <>
                {i.lines.map(l => l.description).join(', ')}
                <br />
                <code className="text-xs text-muted-foreground">{i.id.slice(0, 8)}</code>
              </>
            )
          ],
          [_('Total with VAT'), i => money(i.total)],
          [_('Due'), i => date(i.dueAt)],
          [_('Status'), i => <Status value={i.status} />],
          [
            '',
            i =>
              i.status === 'open' && (
                <div className="flex flex-col gap-2">
                  {methods
                    .filter(m => i.total >= m.min && (!m.max || i.total <= m.max))
                    .map((m, n) => (
                      <Action
                        key={m.code}
                        variant={n ? 'outline' : 'default'}
                        run={() => goPay(`${base}/invoices/${i.id}/pay`, m.code)}
                      >
                        {m.name}
                      </Action>
                    ))}
                </div>
              )
          ]
        ]}
      />
    </Panel>
  );
}

function Members({ base, org, manager, reloadAccess }) {
  const members = useLoad(`${base}/members`);
  const [email, setEmail] = React.useState('');
  const [role, setRole] = React.useState('member');
  const [link, setLink] = React.useState(null);
  const reload = () => {
    members.reload();
    reloadAccess();
  };
  return (
    <Panel title={_('Members')}>
      <List
        from={members}
        empty=""
        columns={[
          [
            _('Name'),
            m => (
              <>
                {m.fullName}
                <br />
                <span className="text-xs text-muted-foreground">{m.email}</span>
              </>
            )
          ],
          [
            _('Role'),
            m =>
              org.role === 'owner' ? (
                <Pick
                  aria-label={_('Role of ${email}', { email: m.email })}
                  value={m.role}
                  options={[
                    ['owner', _('Owner')],
                    ['admin', _('Manager')],
                    ['member', _('Member')]
                  ]}
                  onChange={async next => {
                    try {
                      await api('PATCH', `${base}/members/${m.id}`, { role: next });
                    } catch (e) {
                      toast.error(e.message);
                    }
                    reload();
                  }}
                />
              ) : (
                { owner: _('Owner'), admin: _('Manager'), member: _('Member') }[m.role]
              )
          ],
          [
            '',
            m =>
              (org.role === 'owner' || (manager && m.role === 'member')) && (
                <Action
                  variant="ghost"
                  confirm={_('Remove this member?')}
                  run={async () => {
                    await api('DELETE', `${base}/members/${m.id}`);
                    reload();
                  }}
                  done={_('Member removed')}
                >
                  {_('Remove')}
                </Action>
              )
          ]
        ]}
      />
      {manager && (
        <div className="mt-5 border-t border-border pt-5">
          <Form
            className="flex flex-wrap items-end gap-3"
            submit={_('Create invitation')}
            onSubmit={async () => {
              const invite = await api('POST', `${base}/invites`, { email, role });
              setLink({ email, url: `${window.location.origin}/organization-invite#${invite.token}` });
              setEmail('');
            }}
          >
            <div className="w-64">
              <Field label={_('Invite by email')}>
                <Text type="email" required value={email} onChange={setEmail} />
              </Field>
            </div>
            <div className="w-36">
              <Field label={_('Role')}>
                <Pick
                  value={role}
                  onChange={setRole}
                  options={[['member', _('Member')], ...(org.role === 'owner' ? [['admin', _('Manager')]] : [])]}
                />
              </Field>
            </div>
          </Form>
          {link && (
            <div className="mt-4 rounded-md bg-muted p-3 text-sm">
              <p className="mb-2">
                {_('Send this link to ${email}. It works once, for 7 days.', { email: link.email })}
              </p>
              <div className="flex gap-2">
                <Text
                  readOnly
                  aria-label={_('Invitation link')}
                  value={link.url}
                  onChange={() => {}}
                  onFocus={e => e.target.select()}
                />
                <Action run={() => navigator.clipboard.writeText(link.url)} done={_('Link copied')}>
                  {_('Copy')}
                </Action>
              </div>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

function ApiKeys({ base }) {
  const keys = useLoad(`${base}/api-keys`);
  const [name, setName] = React.useState('');
  const [created, setCreated] = React.useState(null);
  return (
    <Panel
      title={_('API keys')}
      note={_('For your own server to check access and report usage. Never put a key in a website or mobile app.')}
    >
      <List
        from={keys}
        empty={_('No key yet.')}
        columns={[
          [_('Name'), k => k.name],
          [_('Key'), k => <code>{k.prefix}…</code>],
          [_('Created'), k => date(k.createdAt)],
          [
            '',
            k =>
              k.revokedAt ? (
                _('Revoked')
              ) : (
                <Action
                  variant="ghost"
                  confirm={_('Systems using this key stop working.')}
                  run={async () => {
                    await api('DELETE', `${base}/api-keys/${k.id}`);
                    keys.reload();
                  }}
                  done={_('Key revoked')}
                >
                  {_('Revoke')}
                </Action>
              )
          ]
        ]}
      />
      <div className="mt-5 border-t border-border pt-5">
        <Form
          className="flex flex-wrap items-end gap-3"
          submit={_('Create key')}
          onSubmit={async () => {
            setCreated((await api('POST', `${base}/api-keys`, { name })).key);
            setName('');
            keys.reload();
          }}
        >
          <div className="w-64">
            <Field label={_('Name of the new key')}>
              <Text required maxLength={100} value={name} onChange={setName} />
            </Field>
          </div>
        </Form>
        {created && (
          <div className="mt-4 rounded-md bg-muted p-3 text-sm">
            <p className="mb-2">{_('Copy this key now. It is not shown again.')}</p>
            <div className="flex gap-2">
              <Text
                readOnly
                aria-label={_('New API key')}
                value={created}
                onChange={() => {}}
                onFocus={e => e.target.select()}
              />
              <Action run={() => navigator.clipboard.writeText(created)} done={_('Key copied')}>
                {_('Copy')}
              </Action>
            </div>
          </div>
        )}
      </div>
    </Panel>
  );
}

function Profile({ base, org, reload }) {
  const [v, setV] = React.useState(org);
  const on = k => value => setV({ ...v, [k]: value });
  return (
    <Panel title={_('Invoice details')} note={_('Used on the e-invoice for this organization.')}>
      <Form
        submit={_('Save')}
        done={_('Saved')}
        onSubmit={async () => {
          await api('PUT', base, {
            name: v.name,
            legalName: v.legalName,
            taxCode: v.taxCode,
            address: v.address,
            invoiceEmail: v.invoiceEmail
          });
          reload();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={_('Name')}>
            <Text required maxLength={200} value={v.name} onChange={on('name')} />
          </Field>
          <Field label={_('Tax code')}>
            <Text maxLength={14} value={v.taxCode} onChange={on('taxCode')} />
          </Field>
          <Field label={_('Registered company name')}>
            <Text required={!!v.taxCode} maxLength={400} value={v.legalName} onChange={on('legalName')} />
          </Field>
          <Field label={_('Email for invoices')}>
            <Text type="email" maxLength={50} value={v.invoiceEmail} onChange={on('invoiceEmail')} />
          </Field>
        </div>
        <Field label={_('Address')}>
          <Text maxLength={400} value={v.address} onChange={on('address')} />
        </Field>
      </Form>
    </Panel>
  );
}

function One({ org, reloadOrgs }) {
  const base = `/saas/organizations/${org.id}`;
  const manager = org.role !== 'member';
  const sub = useLoad(`${base}/subscription`);
  const access = useLoad(`${base}/access`);
  const [back, setBack] = React.useState(null);
  React.useEffect(() => {
    setBack(new URLSearchParams(window.location.search).has('back'));
  }, []);
  // Coming back from a gateway: ask it now instead of waiting for its message.
  const invoices = useLoad(manager && back !== null ? `${base}/invoices${back ? '?check=1' : ''}` : null);
  const paidNow = back && invoices.data && !invoices.data.invoices.some(i => i.status === 'open');
  React.useEffect(() => {
    if (paidNow) {
      sub.reload();
      access.reload();
    }
  }, [paidNow]);
  const plans = useLoad('/saas/plans');
  const reload = () => Promise.all([sub.reload(), access.reload(), invoices.reload()]);
  return (
    <div className="space-y-6">
      <Plan {...{ base, manager, sub, access, plans, reload }} />
      {manager && <Invoices base={base} invoices={{ ...invoices, refresh: reload }} />}
      <Members {...{ base, org, manager }} reloadAccess={access.reload} />
      {manager && <Profile base={base} org={org} reload={reloadOrgs} />}
      {manager && <ApiKeys base={base} />}
    </div>
  );
}

export default function Organization() {
  const orgs = useLoad('/saas/organizations');
  const [id, setId] = React.useState(null);
  React.useEffect(() => {
    try {
      setId(window.localStorage.getItem('saas-org'));
    } catch {
      /* storage may be blocked */
    }
  }, []);
  const org = orgs.data?.find(o => o.id === id) ?? orgs.data?.[0];
  const pick = value => {
    setId(value);
    try {
      window.localStorage.setItem('saas-org', value);
    } catch {
      /* the choice lasts for this page only */
    }
  };
  return (
    <StorePage active="organization" title={org?.name ?? _('Organization')}>
      {orgs.error && <p role="alert">{orgs.error.message}</p>}
      {orgs.data?.length === 0 && (
        <Panel title={_('You are not in an organization yet')}>
          <Button
            onClick={() => {
              window.location.href = '/pricing';
            }}
          >
            {_('See plans')}
          </Button>
        </Panel>
      )}
      {orgs.data?.length > 1 && (
        <div className="max-w-xs">
          <Field label={_('Organization')}>
            <Pick value={org.id} onChange={pick} options={orgs.data.map(o => [o.id, o.name])} />
          </Field>
        </div>
      )}
      {org && <One key={org.id} org={org} reloadOrgs={orgs.reload} />}
    </StorePage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
