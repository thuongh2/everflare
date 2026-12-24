import { Button } from '@evershop/evershop/components/common/ui/Button';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, AdminPage, api, date, Field, List, Panel, Pick, Status, Text, useLoad } from '../../../ui/kit.js';
import { StepList, withIds } from '../../../ui/flow.js';

const DAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];

function Trail({ steps }) {
  return (
    <ol className="space-y-3 text-sm">
      {steps.map((s, i) => (
        <li key={s.id ?? i} className="flex flex-wrap items-start gap-x-3 gap-y-1">
          <Status value={s.status === 'skipped' ? 'jumped' : s.status} />
          <div className="min-w-0 flex-1 basis-60">
            <p className="font-medium">
              {s.label}
              {s.at && <span className="ml-2 font-normal text-muted-foreground">{date(s.at, true)}</span>}
            </p>
            {s.detail && <p className="whitespace-pre-line break-words text-muted-foreground">{s.detail}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
function Runs({ id, runs, active, clock, reload }) {
  const [open, setOpen] = React.useState(null);
  const show = async run => setOpen(open?.id === run ? null : await api('GET', `/saas/admin/flows/runs/${run}`));
  const answer = what => async () => {
    setOpen(await api('POST', `/saas/admin/flows/runs/${open.id}`, { what }));
    await reload();
  };
  return (
    <Panel
      title={_('Run history')}
      note={_('Kept for 90 days.')}
      actions={
        <div className="flex gap-2">
          {clock && active && (
            <Action
              run={async () => {
                await api('POST', `/saas/admin/flows/item/${id}/run`);
                await reload();
              }}
              done={_('It starts within 10 seconds')}
            >
              {_('Run it now')}
            </Action>
          )}
          <Action
            variant="ghost"
            run={async () => {
              await reload();
              if (open) setOpen(await api('GET', `/saas/admin/flows/runs/${open.id}`));
            }}
          >
            {_('Refresh')}
          </Action>
        </div>
      }
    >
      {open && (
        <div className="mb-5 rounded-lg border border-border p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">{open.subject}</h3>
            <div className="flex gap-2">
              {open.status === 'failed' && active && (
                <Action run={answer('go')} done={_('It starts within 10 seconds')}>
                  {_('Go on from the failed step')}
                </Action>
              )}
              {['waiting', 'queued'].includes(open.status) && (
                <Action confirm={_('Stop this run?')} run={answer('stop')}>
                  {_('Stop')}
                </Action>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(null)}>
                {_('Close')}
              </Button>
            </div>
          </div>
          {open.error && (
            <p role="alert" className="mb-3 text-sm text-destructive">
              {open.error}
            </p>
          )}
          {open.steps.length ? (
            <Trail steps={open.steps} />
          ) : (
            <p className="text-sm text-muted-foreground">{_('Not started yet.')}</p>
          )}
          {open.status === 'waiting' && (
            <p className="mt-3 text-sm">{_('Goes on at ${date}.', { date: date(open.resumeAt, true) })}</p>
          )}
        </div>
      )}
      <List
        from={{ data: runs }}
        empty={_('It has not run yet.')}
        columns={[
          [_('Time'), r => <span className="whitespace-nowrap">{date(r.at, true)}</span>],
          [_('For'), r => r.subject],
          [
            _('Status'),
            r => (
              <>
                <Status value={{ waiting: 'later', skipped: 'jumped', stopped: 'halted' }[r.status] ?? r.status} />
                {r.status === 'waiting' && (
                  <span className="mt-1 block text-xs">{_('until ${date}', { date: date(r.resumeAt, true) })}</span>
                )}
                {r.error && <span className="mt-1 block max-w-xs text-xs">{r.error}</span>}
              </>
            )
          ],
          ['', r => <Action run={() => show(r.id)}>{open?.id === r.id ? _('Hide') : _('Steps')}</Action>]
        ]}
      />
    </Panel>
  );
}

export default function Workflow() {
  const info = useLoad('/saas/admin/flows/catalog');
  const [id, setId] = React.useState(null);
  const [f, setF] = React.useState(null);
  const [saved, setSaved] = React.useState('');
  const [trial, setTrial] = React.useState(null);
  const [error, setError] = React.useState(null);
  const take = data => {
    const next = { ...data, definition: { ...data.definition, steps: withIds(data.definition.steps) } };
    setF(next);
    setSaved(JSON.stringify([next.name, next.definition]));
    setId(next.id);
  };
  const load = async key => {
    try {
      take(await api('GET', `/saas/admin/flows/item/${key}`));
    } catch (e) {
      setError(e.message);
    }
  };
  React.useEffect(() => {
    const key = window.location.pathname.split('/').filter(Boolean).pop();
    if (key !== 'new') {
      load(key);
      return;
    }
    let d = null;
    try {
      d = JSON.parse(window.sessionStorage.getItem('workflow-draft'));
    } catch {
      /* start empty */
    }
    setId('new');
    setF({
      name: d?.name ?? '',
      active: false,
      runs: [],
      definition: { trigger: 'order_new', ...d?.definition, steps: withIds(d?.definition?.steps ?? []) }
    });
  }, []);
  const c = info.data;
  const dirty = f && JSON.stringify([f.name, f.definition]) !== saved;
  React.useEffect(() => {
    const warn = e => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  if (!f || !c)
    return (
      <AdminPage title={_('Workflow')}>
        <p role={error || info.error ? 'alert' : 'status'} className="text-sm">
          {error ?? info.error?.message ?? _('Loading…')}
        </p>
      </AdminPage>
    );
  const d = f.definition;
  const trigger = c.triggers.find(t => t.key === d.trigger);
  const change = next => {
    setF({ ...f, definition: { ...d, ...next } });
    setTrial(null);
  };
  const fresh = id === 'new';
  const save = async () => {
    const out = await api(fresh ? 'POST' : 'PUT', fresh ? '/saas/admin/flows' : `/saas/admin/flows/item/${id}`, {
      name: f.name,
      definition: d
    });
    take(out);
    if (fresh) {
      window.history.replaceState(null, '', `/admin/saas/workflows/${out.id}`);
      try {
        window.sessionStorage.removeItem('workflow-draft');
      } catch {
        /* nothing stored */
      }
    }
    return out;
  };
  const flip = async () => {
    let key = id;
    if (!f.active && dirty) key = (await save()).id;
    take(await api('POST', `/saas/admin/flows/item/${key}/switch`, { active: !f.active }));
    toast.success(f.active ? _('Switched off') : _('Switched on'));
  };
  const at = d.schedule ?? { every: 'day', time: '08:00' };
  const clock = d.trigger === 'schedule';
  return (
    <AdminPage title={f.name || _('New workflow')}>
      <div className="flow-bar flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-3">
        <Status value={f.active ? 'active' : 'paused'} />
        {dirty && <span className="text-sm text-muted-foreground">{_('Not saved')}</span>}
        <span className="flex-1" />
        <Action
          size="default"
          run={async () => {
            setTrial(await api('POST', '/saas/admin/flows/test', { definition: d }));
          }}
        >
          {_('Try it out')}
        </Action>
        <Action size="default" disabled={!dirty} run={save} done={_('Saved')}>
          {_('Save')}
        </Action>
        <Action
          size="default"
          variant={f.active ? 'outline' : 'default'}
          confirm={f.active && f.runs.some(r => r.status === 'waiting') ? _('Waiting runs will stop too.') : undefined}
          run={flip}
        >
          {f.active ? _('Switch off') : _('Switch on')}
        </Action>
      </div>
      {trial && (
        <Panel
          title={_('Trial with ${name}', { name: trial.subject })}
          note={_('Nothing was sent or changed.')}
          actions={
            <Button type="button" size="sm" variant="ghost" onClick={() => setTrial(null)}>
              {_('Close')}
            </Button>
          }
        >
          <Trail steps={trial.steps} />
        </Panel>
      )}
      <Panel>
        <div className="max-w-md">
          <Field label={_('Name')}>
            <Text
              maxLength={150}
              value={f.name}
              onChange={name => setF({ ...f, name })}
              placeholder="Nhắc khách chuyển khoản"
            />
          </Field>
        </div>
      </Panel>
      <div className="flow">
        <section className="flow-card is-trigger" aria-label={_('Starts when')}>
          <Field label={_('Starts when')}>
            <Pick
              value={d.trigger}
              onChange={key => {
                const next = c.triggers.find(t => t.key === key);
                const same =
                  JSON.stringify(next.fields.map(x => x.key)) === JSON.stringify(trigger.fields.map(x => x.key));
                if (
                  same ||
                  !d.steps.length ||
                  window.confirm(_('The steps use facts of the old event and will be removed. Go on?'))
                )
                  change({ trigger: key, schedule: key === 'schedule' ? at : undefined, steps: same ? d.steps : [] });
              }}
              options={c.triggers.map(t => [t.key, t.label])}
            />
          </Field>
          {clock && (
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <Field label={_('Every')}>
                <Pick
                  value={at.every}
                  onChange={every =>
                    change({ schedule: { every, time: at.time, ...(every === 'day' ? {} : { day: 1 }) } })
                  }
                  options={[
                    ['day', _('day')],
                    ['week', _('week')],
                    ['month', _('month')]
                  ]}
                />
              </Field>
              {at.every === 'week' && (
                <Field label={_('On')}>
                  <Pick
                    value={String(at.day)}
                    onChange={x => change({ schedule: { ...at, day: Number(x) } })}
                    options={DAYS.map((x, i) => [String(i), x])}
                  />
                </Field>
              )}
              {at.every === 'month' && (
                <Field label={_('On day')}>
                  <Pick
                    value={String(at.day)}
                    onChange={x => change({ schedule: { ...at, day: Number(x) } })}
                    options={Array.from({ length: 28 }, (x, i) => [String(i + 1), String(i + 1)])}
                  />
                </Field>
              )}
              <Field label={_('At (Vietnam time)')}>
                <Text type="time" value={at.time} onChange={time => change({ schedule: { ...at, time } })} />
              </Field>
            </div>
          )}
        </section>
        <StepList steps={d.steps} onChange={steps => change({ steps })} c={{ ...c, trigger, all: d.steps }} />
        <p className="flow-end">{_('End')}</p>
      </div>
      {!fresh && (
        <Runs
          id={id}
          runs={f.runs}
          active={f.active}
          clock={clock}
          reload={async () => {
            const out = await api('GET', `/saas/admin/flows/item/${id}`);
            setF(old => ({ ...old, runs: out.runs }));
          }}
        />
      )}
      {!fresh && !f.active && (
        <Action
          variant="ghost"
          confirm={_('Delete this workflow and its history?')}
          run={async () => {
            await api('DELETE', `/saas/admin/flows/item/${id}`);
            setSaved(JSON.stringify([f.name, d]));
            window.location.href = '/admin/saas/workflows';
          }}
        >
          {_('Delete workflow')}
        </Action>
      )}
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
