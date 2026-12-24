import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import {
  Action,
  AdminPage,
  api,
  Area,
  date,
  Field,
  Form,
  List,
  Panel,
  Pick,
  Status,
  Text,
  useLoad
} from '../../../ui/kit.js';
import { saveFile } from '../../../ui/legal.js';

const Late = ({ due, late, children }) => (
  <span className={late ? 'font-semibold text-destructive' : ''}>
    {date(due, true)}
    {late && ` (${_('overdue')})`}
    {children}
  </span>
);
const paper = path => async () => {
  const f = await api('POST', path);
  saveFile(f.name, f.html, 'text/html');
};

function Duty({ d, reload }) {
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState({
    status: d.status === 'todo' ? 'done' : d.status,
    doneOn: d.doneOn ?? '',
    note: d.note
  });
  return (
    <li className="py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-prose space-y-1 text-sm">
          <p className="text-base font-medium">{d.title}</p>
          <p>{d.how}</p>
          {d.says && <p className="text-muted-foreground">{d.says}</p>}
          <p className="text-muted-foreground">{d.law}</p>
          {d.due && (
            <p>
              {_('Deadline')}: <Late due={d.due} late={d.late} />
            </p>
          )}
          {!d.auto && d.status !== 'todo' && (
            <p>
              {d.doneOn && `${date(d.doneOn)}. `}
              {d.note}
            </p>
          )}
        </div>
        <div className="flex items-center gap-3">
          <Status value={{ done: 'done', todo: 'todo', na: 'na' }[d.status]} />
          {!d.auto && !open && <Action run={async () => setOpen(true)}>{_('Update')}</Action>}
        </div>
      </div>
      {open && (
        <div className="mt-4 rounded-md bg-muted/50 p-4">
          <Form
            submit={_('Save')}
            done={_('Saved')}
            onSubmit={async () => {
              await api('PUT', `/saas/admin/duties/${d.id}`, v);
              setOpen(false);
              await reload();
            }}
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label={_('Status')}>
                <Pick
                  value={v.status}
                  onChange={status => setV({ ...v, status })}
                  options={[
                    ['done', _('Done')],
                    ['na', _('Does not apply')],
                    ['todo', _('To do')]
                  ]}
                />
              </Field>
              {v.status === 'done' && (
                <Field label={_('Done on')}>
                  <Text required type="date" value={v.doneOn} onChange={doneOn => setV({ ...v, doneOn })} />
                </Field>
              )}
              <Field label={v.status === 'na' ? _('Why') : _('File number, note')}>
                <Text
                  maxLength="500"
                  required={v.status === 'na'}
                  value={v.note}
                  onChange={note => setV({ ...v, note })}
                />
              </Field>
            </div>
          </Form>
        </div>
      )}
    </li>
  );
}
function Duties() {
  const list = useLoad('/saas/admin/duties');
  const left = list.data?.filter(d => d.status === 'todo').length;
  return (
    <Panel
      title={_('What to declare and publish')}
      note={_('Put together from the laws in force in December 2026. It is a checklist, not legal advice.')}
      actions={<Action run={paper('/saas/admin/dossier')}>{_('Download the data processing record')}</Action>}
    >
      {list.error && (
        <p role="alert" className="text-sm text-destructive">
          {list.error.message}
        </p>
      )}
      {list.data && (
        <p className="text-sm font-medium">
          {left ? _('${n} left to do', { n: String(left) }) : _('Nothing left to do')}
        </p>
      )}
      <ul className="divide-y divide-border">
        {list.data &&
          [...list.data]
            .sort((a, b) => (a.status === 'todo' ? 0 : 1) - (b.status === 'todo' ? 0 : 1))
            .map(d => <Duty key={`${d.id}${d.status}${d.doneOn}`} d={d} reload={list.reload} />)}
      </ul>
    </Panel>
  );
}

const local = d => new Date(+new Date(d) + 7 * 36e5).toISOString().slice(0, 16);
function IncidentForm({ from, close, reload }) {
  const [v, setV] = React.useState(
    from ? { title: from.title, foundAt: local(from.foundAt), ...from.data } : { title: '', foundAt: local(new Date()) }
  );
  const on = k => value => setV(o => ({ ...o, [k]: value }));
  const { title, foundAt, ...data } = v;
  const long = (k, label, required) => (
    <Field label={label}>
      <Area required={required} value={v[k]} onChange={on(k)} />
    </Field>
  );
  return (
    <Form
      submit={_('Save')}
      done={_('Saved')}
      onSubmit={async () => {
        await api(from ? 'PUT' : 'POST', `/saas/admin/incidents${from ? `/${from.id}` : ''}`, {
          title,
          foundAt: `${foundAt}:00+07:00`,
          data
        });
        close();
        await reload();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('Short name')}>
          <Text required maxLength="200" value={title} onChange={on('title')} />
        </Field>
        <Field label={_('Found at (Vietnam time)')}>
          <Text required type="datetime-local" value={foundAt} onChange={on('foundAt')} />
        </Field>
      </div>
      {long('what', _('What happened'), true)}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={_('Where')}>
          <Text value={v.where} onChange={on('where')} />
        </Field>
        <Field label={_('Who is affected')}>
          <Text value={v.people} onChange={on('people')} />
        </Field>
        <Field label={_('Kinds of data')}>
          <Text value={v.dataTypes} onChange={on('dataTypes')} />
        </Field>
        <Field label={_('How much data')}>
          <Text value={v.amount} onChange={on('amount')} />
        </Field>
      </div>
      {long('harm', _('Possible harm'))}
      {long('measures', _('What was done and will be done'))}
      <button type="button" className="text-sm underline" onClick={close}>
        {_('Cancel')}
      </button>
    </Form>
  );
}
function Reported({ i, reload }) {
  const [ref, setRef] = React.useState('');
  return (
    <form className="flex flex-wrap items-end gap-2" onSubmit={e => e.preventDefault()}>
      <Field label={_('Where it was sent, receipt number')}>
        <Text value={ref} onChange={setRef} />
      </Field>
      <Action
        disabled={!ref.trim()}
        done={_('Saved')}
        run={async () => {
          await api('POST', `/saas/admin/incidents/${i.id}/step`, { step: 'reported', ref });
          await reload();
        }}
      >
        {_('Reported to the authority')}
      </Action>
    </form>
  );
}
function Incidents() {
  const list = useLoad('/saas/admin/incidents');
  const [open, setOpen] = React.useState(null);
  const step = (i, s) => async () => {
    await api('POST', `/saas/admin/incidents/${i.id}/step`, { step: s });
    await list.reload();
  };
  return (
    <Panel
      title={_('Data incidents')}
      note={_(
        'A leak, loss or misuse of personal data that can harm people must be reported to the Ministry of Public Security within 72 hours of finding it. Keep the records for at least 5 years.'
      )}
      actions={
        open !== 'new' && (
          <Action variant="default" run={async () => setOpen('new')}>
            {_('Record an incident')}
          </Action>
        )
      }
    >
      {open === 'new' && (
        <div className="mb-5 rounded-md bg-muted/50 p-4">
          <IncidentForm close={() => setOpen(null)} reload={list.reload} />
        </div>
      )}
      {list.error && (
        <p role="alert" className="text-sm text-destructive">
          {list.error.message}
        </p>
      )}
      {list.data && !list.data.length && <p className="text-sm text-muted-foreground">{_('No incident recorded.')}</p>}
      <ul className="divide-y divide-border">
        {list.data?.map(i => (
          <li key={i.id} className="space-y-2 py-4 text-sm">
            <p className="text-base font-medium">{i.title}</p>
            <p>
              {_('Found')} {date(i.foundAt, true)}.{' '}
              {i.reportedAt ? (
                `${_('Reported to the authority')} ${date(i.reportedAt, true)}, ${i.ref}`
              ) : (
                <>
                  {_('Report by')} <Late due={i.due} late={i.late} />
                </>
              )}
              {i.toldAt && `. ${_('People told')} ${date(i.toldAt, true)}`}
              {i.closedAt && `. ${_('Closed')} ${date(i.closedAt, true)}`}
            </p>
            <p className="max-w-prose whitespace-pre-line text-muted-foreground">{i.data.what}</p>
            {open === i.id ? (
              <div className="rounded-md bg-muted/50 p-4">
                <IncidentForm from={i} close={() => setOpen(null)} reload={list.reload} />
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                {!i.closedAt && !i.reportedAt && <Reported i={i} reload={list.reload} />}
                {!i.closedAt && !i.toldAt && <Action run={step(i, 'told')}>{_('People were told')}</Action>}
                <Action run={paper(`/saas/admin/incidents/${i.id}/paper`)}>{_('Download the report')}</Action>
                {!i.closedAt && (
                  <>
                    <Action variant="ghost" run={async () => setOpen(i.id)}>
                      {_('Edit')}
                    </Action>
                    <Action
                      variant="ghost"
                      confirm={_('A closed record cannot be changed. Close it?')}
                      run={step(i, 'closed')}
                    >
                      {_('Close')}
                    </Action>
                  </>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

const what = () => ({
  login: _('Signed in'),
  logout: _('Signed out'),
  failed: _('Wrong password'),
  register: _('Account created')
});
function Logs() {
  const logins = useLoad('/saas/admin/logins');
  const audit = useLoad('/saas/admin/audit');
  const [v, setV] = React.useState({});
  const [mail, setMail] = React.useState('');
  const [consents, setConsents] = React.useState(null);
  const on = k => value => setV(o => ({ ...o, [k]: value }));
  return (
    <>
      <Panel
        title={_('Sign-in log')}
        note={_(
          'Accounts, time, IP and source port. It cannot be edited, or deleted before 12 months. Below are the last 200 entries.'
        )}
      >
        <Form
          className="mb-5 flex flex-wrap items-end gap-3"
          submit={_('Export')}
          onSubmit={async () => {
            const f = await api('POST', '/saas/admin/logins/export', v);
            saveFile('nhat-ky-dang-nhap.csv', f.csv, 'text/csv');
          }}
        >
          <Field label={_('Email or IP')}>
            <Text value={v.search} onChange={on('search')} />
          </Field>
          <Field label={_('From')}>
            <Text type="date" value={v.from} onChange={on('from')} />
          </Field>
          <Field label={_('Until')}>
            <Text type="date" value={v.to} onChange={on('to')} />
          </Field>
        </Form>
        <List
          from={logins}
          empty={_('Nothing recorded yet.')}
          columns={[
            [_('Time'), l => date(l.at, true)],
            [
              _('Sign-in account'),
              l => (
                <>
                  {l.email}
                  <br />
                  <span className="text-muted-foreground">{l.kind === 'admin' ? _('Admin') : _('Customer')}</span>
                </>
              )
            ],
            [_('What'), l => what()[l.event]],
            ['IP', l => `${l.ip ?? ''}${l.port ? `, ${_('port')} ${l.port}` : ''}`]
          ]}
        />
      </Panel>
      <Panel
        title={_('Proof of consent')}
        note={_('What one person agreed to or refused, when, where and with which version of the terms.')}
      >
        <Form
          className="flex flex-wrap items-end gap-3"
          submit={_('Look up')}
          onSubmit={async () => setConsents(await api('POST', '/saas/admin/consents', { email: mail }))}
        >
          <Field label={_('Email')}>
            <Text required type="email" value={mail} onChange={setMail} />
          </Field>
        </Form>
        {consents && (
          <div className="mt-5">
            <List
              from={{ data: consents }}
              empty={_('Nothing recorded yet.')}
              columns={[
                [_('Time'), c => date(c.at, true)],
                [
                  _('Purpose'),
                  c =>
                    ({
                      terms: _('Terms of sale'),
                      marketing: _('Marketing messages'),
                      analytics: _('Usage statistics')
                    })[c.purpose] ?? c.purpose
                ],
                [_('Answer'), c => (c.granted ? _('Agreed') : _('Refused'))],
                [
                  _('Where'),
                  c =>
                    ({
                      account: _('Privacy page'),
                      register: _('Sign-up form'),
                      checkout: _('Checkout'),
                      cookie: _('Question on the page'),
                      email: _('Link in an email')
                    })[c.source] ?? c.source
                ],
                [_('Version'), c => c.version],
                ['IP', c => c.ip]
              ]}
            />
          </div>
        )}
      </Panel>
      <Panel
        title={_('Audit log')}
        note={_('Every change an admin made or tried to make, newest first. It cannot be edited.')}
      >
        <List
          from={audit}
          empty={_('Nothing recorded yet.')}
          columns={[
            [_('Time'), a => date(a.at, true)],
            [
              _('Admin'),
              a => (
                <>
                  {a.adminEmail}
                  {a.ip && (
                    <>
                      <br />
                      <span className="text-muted-foreground">{a.ip}</span>
                    </>
                  )}
                </>
              )
            ],
            [
              _('Action'),
              a => (
                <>
                  <span>{a.route}</span>
                  <br />
                  <code className="break-all text-xs">
                    {a.method} {a.path}
                  </code>
                </>
              )
            ],
            [_('Result'), a => (a.status < 400 ? _('Done') : `${_('Refused')} (${a.status})`)]
          ]}
        />
      </Panel>
    </>
  );
}

const VIEWS = { duties: Duties, incidents: Incidents, logs: Logs };
export default function Compliance() {
  const [tab, setTab] = React.useState('duties');
  React.useEffect(() => {
    const h = window.location.hash.slice(1);
    if (h === 'requests') window.location.replace('/admin/saas/requests'); // moved to the Sale menu
    if (Object.hasOwn(VIEWS, h)) setTab(h);
  }, []);
  const names = { duties: _('To do'), incidents: _('Incidents'), logs: _('Logs') };
  const View = VIEWS[tab];
  return (
    <AdminPage title={_('Compliance')}>
      <nav aria-label={_('Compliance')} className="flex gap-6 overflow-x-auto border-b border-border">
        {Object.keys(VIEWS).map(id => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setTab(id);
              window.history.replaceState(null, '', `#${id}`);
            }}
            className={`-mb-px whitespace-nowrap border-b-2 py-2.5 text-sm ${tab === id ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {names[id]}
          </button>
        ))}
      </nav>
      <View />
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
