import { Button } from '@evershop/evershop/components/common/ui/Button';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, AdminPage, api, Area, date, Form, List, Panel, Status, useLoad } from '../../../ui/kit.js';

/** A template or an AI draft travels to the editor inside this browser tab. Nothing is saved until staff press Save. */
const openDraft = d => {
  try {
    window.sessionStorage.setItem('workflow-draft', JSON.stringify(d));
  } catch {
    /* the editor then starts empty */
  }
  window.location.href = '/admin/saas/workflows/new';
};

export default function Workflows() {
  const flows = useLoad('/saas/admin/flows');
  const info = useLoad('/saas/admin/flows/catalog');
  const [wish, setWish] = React.useState('');
  const c = info.data;
  const start = key => c.triggers.find(t => t.key === key)?.label;
  return (
    <AdminPage title={_('Workflows')}>
      <Panel
        title={_('Your workflows')}
        note={_('Something happens, conditions are checked, then the store acts by itself.')}
        actions={
          <Button
            type="button"
            onClick={() => {
              try {
                window.sessionStorage.removeItem('workflow-draft');
              } catch {
                /* nothing stored */
              }
              window.location.href = '/admin/saas/workflows/new';
            }}
          >
            {_('New workflow')}
          </Button>
        }
      >
        <List
          from={flows}
          empty={_('No workflow yet. Start from a template below.')}
          columns={[
            [
              _('Name'),
              f => (
                <>
                  <a className="font-medium underline" href={`/admin/saas/workflows/${f.id}`}>
                    {f.name}
                  </a>
                  <br />
                  <span className="text-xs text-muted-foreground">{f.triggerLabel}</span>
                </>
              )
            ],
            [
              _('Status'),
              f => (
                <>
                  <Status value={f.active ? 'active' : 'paused'} />
                  {f.active && f.orphan && (
                    <span className="mt-1 block max-w-xs text-xs text-destructive">
                      {_('The account that switched it on is gone. Switch it off and on again.')}
                    </span>
                  )}
                </>
              )
            ],
            [_('Runs in 30 days'), f => f.runs || ''],
            [_('Waiting'), f => f.waiting || ''],
            [_('Failed'), f => f.failed || ''],
            [_('Last run'), f => date(f.last, true)],
            [
              '',
              f => (
                <Action
                  confirm={
                    f.active
                      ? f.waiting
                        ? _('${n} waiting runs will stop too.', { n: f.waiting })
                        : _('Switch it off?')
                      : undefined
                  }
                  run={async () => {
                    await api('POST', `/saas/admin/flows/item/${f.id}/switch`, { active: !f.active });
                    await flows.reload();
                  }}
                >
                  {f.active ? _('Switch off') : _('Switch on')}
                </Action>
              )
            ]
          ]}
        />
      </Panel>
      {c?.ai && (
        <Panel
          title={_('Describe it, AI writes it')}
          note={_('AI only prepares a draft. You read it, try it and switch it on.')}
        >
          <Form
            submit={_('Write the draft')}
            onSubmit={async () => openDraft(await api('POST', '/saas/admin/flows/draft', { text: wish }))}
          >
            <Area
              aria-label={_('Describe it, AI writes it')}
              required
              maxLength={2000}
              value={wish}
              onChange={setWish}
              placeholder="Khi đơn trên 5 triệu đã thanh toán, nhắn Zalo cho nhân viên và 7 ngày sau khi giao thì gửi email xin đánh giá"
            />
          </Form>
        </Panel>
      )}
      {c && (
        <Panel title={_('Templates')} note={_('Opens in the editor, switched off, so you can change it first.')}>
          <ul className="divide-y divide-border">
            {c.templates.map(t => (
              <li key={t.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">{t.name}</p>
                  <p className="text-sm text-muted-foreground">
                    {start(t.definition.trigger)}. {t.note}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openDraft({ name: t.name, definition: t.definition })}
                >
                  {_('Use this')}
                </Button>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      {c && (
        <Panel
          title={_('Check webhooks from this store')}
          note={_(
            'Webhook steps are signed the Standard Webhooks way. The receiver checks the signature with this secret.'
          )}
        >
          <details>
            <summary className="cursor-pointer text-sm underline underline-offset-4">{_('Show the secret')}</summary>
            <code className="mt-2 block break-all rounded-md bg-muted p-3 text-sm">{c.secret}</code>
          </details>
        </Panel>
      )}
    </AdminPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
