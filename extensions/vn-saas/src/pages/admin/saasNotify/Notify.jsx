import { Button } from '@evershop/evershop/components/common/ui/Button';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, SettingPage, api, date, Field, List, Num, Panel, Status, Text, useLoad } from '../../../ui/kit.js';
import { Clear, Part, Secret, source, useSettings } from '../../../ui/settings.js';

const names = { telegram: 'Telegram', zalo: 'Zalo' };
const channels = Object.keys(names);

function Recipients({ channel, value, onChange }) {
  const [found, setFound] = React.useState(null);
  const [id, setId] = React.useState('');
  const [name, setName] = React.useState('');
  const has = c => value.some(v => v.id === c.id);
  const add = c => {
    if (!has(c)) onChange([...value, { id: c.id, name: c.name }]);
  };
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">{_('Who receives the messages')}</legend>
      {value.length === 0 ? (
        <p className="text-sm text-muted-foreground">{_('Nobody yet, so nothing is sent.')}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {value.map(c => (
            <li key={c.id} className="flex items-center gap-1 rounded-md border border-border py-1 pl-3 pr-1 text-sm">
              {c.name}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`${_('Remove')}: ${c.name}`}
                onClick={() => onChange(value.filter(v => v.id !== c.id))}
              >
                {_('Remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm">{_('Each person first sends any message to the bot. Then:')}</p>
      <Action run={async () => setFound(await api('POST', '/saas/admin/notify/find', { channel }))}>
        {_('Find people')}
      </Action>
      {found && (
        <div className="text-sm">
          <p>{_('Bot: ${name}', { name: found.bot })}</p>
          {found.chats.length === 0 ? (
            <p>{_('Nobody has written to the bot lately. Send it a message and press the button again.')}</p>
          ) : (
            <ul className="mt-2 flex flex-wrap gap-2">
              {found.chats.map(c => (
                <li key={c.id}>
                  <Button type="button" size="sm" variant="outline" disabled={has(c)} onClick={() => add(c)}>
                    {has(c) ? _('${name} added', { name: c.name }) : _('Add ${name}', { name: c.name })}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <details className="text-sm">
        <summary className="cursor-pointer underline underline-offset-4">{_('Add by chat id')}</summary>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="w-44">
            <Field label="Chat ID">
              <Text value={id} maxLength={64} onChange={setId} />
            </Field>
          </div>
          <div className="w-44">
            <Field label={_('Name')}>
              <Text value={name} maxLength={100} onChange={setName} />
            </Field>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!id.trim() || !name.trim()}
            onClick={() => {
              add({ id: id.trim(), name: name.trim() });
              setId('');
              setName('');
            }}
          >
            {_('Add')}
          </Button>
        </div>
      </details>
    </fieldset>
  );
}

function Channel({ channel, p, note, done }) {
  const token = `${channel}Token`;
  const chats = `${channel}Chats`;
  const k = p.config.keys[token];
  const ready = k.from !== 'none';
  return (
    <Part
      {...p}
      title={names[channel]}
      names={[token, chats, ...(channel === 'zalo' ? ['zaloMonthlyLimit'] : [])]}
      note={note}
      extra={
        ready && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Action
              disabled={!p.config[chats].length}
              done={_('Test message sent')}
              run={async () => {
                try {
                  await api('POST', '/saas/admin/notify/test', { channel });
                } finally {
                  done();
                }
              }}
            >
              {_('Send a test message')}
            </Action>
            <Clear names={[token]} saved={p.saved} />
          </div>
        )
      }
    >
      {(v, on) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={_('Bot token')} hint={source(k)}>
              <Secret info={k} value={v[token]} onChange={on(token)} />
            </Field>
            {channel === 'zalo' && (
              <Field
                label={_('Messages allowed per month')}
                hint={_('For the statistics only. 3,000 on the free Zalo plan. 0 = do not show.')}
              >
                <Num required max="10000000" value={v.zaloMonthlyLimit} onChange={on('zaloMonthlyLimit')} />
              </Field>
            )}
          </div>
          {ready ? (
            <Recipients channel={channel} value={v[chats]} onChange={on(chats)} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {_('Save the token first, then choose who receives the messages.')}
            </p>
          )}
        </>
      )}
    </Part>
  );
}

const Email = ({ p }) => {
  const k = p.config.keys;
  return (
    <Part
      {...p}
      title={_('Email')}
      names={['smtpHost', 'smtpPort', 'smtpUser', 'smtpPassword', 'smtpFrom']}
      note={_(
        "For workflows and for the store's own emails, such as order confirmations. Any SMTP server works: your domain mail, Gmail with an app password, Amazon SES, Resend…"
      )}
      extra={
        k.smtpHost.from !== 'none' &&
        k.smtpFrom.from !== 'none' && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-4">
            <Action done={_('Test email sent to your own address')} run={() => api('POST', '/saas/admin/mail/test')}>
              {_('Send a test email')}
            </Action>
            <Clear names={['smtpHost', 'smtpUser', 'smtpPassword', 'smtpFrom']} saved={p.saved} />
          </div>
        )
      }
    >
      {(v, on) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={_('SMTP server')} hint={source(k.smtpHost)}>
            <Text value={v.smtpHost} onChange={on('smtpHost')} placeholder="smtp.example.com" />
          </Field>
          <Field label={_('Port')} hint={_('587 or 465')}>
            <Num min="1" max="65535" value={v.smtpPort} onChange={on('smtpPort')} />
          </Field>
          <Field label={_('User name')} hint={source(k.smtpUser)}>
            <Text autoComplete="off" value={v.smtpUser} onChange={on('smtpUser')} />
          </Field>
          <Field label={_('Password')} hint={source(k.smtpPassword)}>
            <Secret info={k.smtpPassword} value={v.smtpPassword} onChange={on('smtpPassword')} />
          </Field>
          <Field label={_('Sender')} hint={source(k.smtpFrom)}>
            <Text value={v.smtpFrom} onChange={on('smtpFrom')} placeholder="SẢI <shop@example.com>" />
          </Field>
        </div>
      )}
    </Part>
  );
};
const Events = ({ p, events }) => (
  <Part {...p} title={_('What to notify')} names={['notifyEvents']} note={_('Choose where each kind of news goes.')}>
    {(v, on) => {
      const all = v.notifyEvents;
      const flip = (event, channel) => {
        const now = all[event] ?? [];
        on('notifyEvents')({
          ...all,
          [event]: now.includes(channel) ? now.filter(c => c !== channel) : [...now, channel]
        });
      };
      return (
        <table className="w-full max-w-2xl text-left text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2 pr-4 font-medium">{_('Kind of news')}</th>
              {channels.map(c => (
                <th key={c} className="w-20 py-2 text-center font-medium">
                  {names[c]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.map(e => (
              <tr key={e.key} className="border-b border-border last:border-0">
                <td className="py-1 pr-4">{e.label}</td>
                {channels.map(c => (
                  <td key={c} className="text-center">
                    <label className="inline-grid size-10 cursor-pointer place-items-center">
                      <input
                        type="checkbox"
                        className="size-4"
                        aria-label={`${e.label}: ${names[c]}`}
                        checked={(all[e.key] ?? []).includes(c)}
                        onChange={() => flip(e.key, c)}
                      />
                    </label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }}
  </Part>
);

function Stats({ info, range, setRange, limit }) {
  const [at, setAt] = React.useState(null);
  const { daily, month, byEvent } = info;
  const top = Math.ceil(Math.max(4, ...daily.map(d => Math.max(d.telegram, d.zalo))) / 2) * 2;
  const day = s => {
    const [, m, d] = s.split('-');
    return `${+d}/${+m}`;
  };
  const every = Math.ceil(daily.length / 7);
  const shown = at === null ? null : daily[at];
  const total = c => (shown ? shown[c] : daily.reduce((n, d) => n + d[c], 0)).toLocaleString('vi-VN');
  const share = limit > 0 ? month.zalo / limit : 0;
  return (
    <Panel
      title={_('Messages sent')}
      actions={
        <div className="admin-range" role="group" aria-label={_('Period')}>
          {[
            ['7', _('7 days')],
            ['30', _('30 days')],
            ['90', _('90 days')]
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={range === k}
              onClick={() => {
                setAt(null);
                setRange(k);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      <dl className="notify-figures">
        <div>
          <dt>{_('Telegram this month')}</dt>
          <dd>{month.telegram.toLocaleString('vi-VN')}</dd>
        </div>
        <div>
          <dt>{_('Zalo this month')}</dt>
          <dd>
            {month.zalo.toLocaleString('vi-VN')}
            {limit > 0 && <small> / {limit.toLocaleString('vi-VN')}</small>}
          </dd>
          {limit > 0 && (
            <dd className="notify-meter" aria-hidden="true">
              <span className={share >= 0.8 ? 'is-high' : ''} style={{ width: `${Math.min(100, share * 100)}%` }} />
            </dd>
          )}
        </div>
      </dl>
      {share >= 0.8 && (
        <p role="alert" className="mb-4 text-sm text-destructive">
          {_('Zalo is close to its monthly limit. Turn off some kinds of news for Zalo, or raise your Zalo plan.')}
        </p>
      )}
      <p className="mb-3 flex flex-wrap gap-x-5 text-sm" aria-live="polite">
        <strong>{shown ? day(shown.day) : _('${n} days', { n: range })}</strong>
        {channels.map(c => (
          <span key={c} className={`notify-key is-${c}`}>
            {names[c]}: <strong>{total(c)}</strong>
          </span>
        ))}
      </p>
      <div className="admin-chart" onMouseLeave={() => setAt(null)}>
        <div className="axis" aria-hidden="true">
          {[top, top / 2, 0].map(v => (
            <span key={v}>{v}</span>
          ))}
        </div>
        <div
          className="plot"
          role="img"
          aria-label={
            daily
              .filter(d => d.telegram + d.zalo)
              .map(d => `${day(d.day)}: Telegram ${d.telegram}, Zalo ${d.zalo}`)
              .join('; ') || _('No message yet.')
          }
        >
          {daily.map((d, i) => (
            <div
              key={d.day}
              className={`slot ${at === i ? 'is-on' : ''}`}
              onMouseEnter={() => setAt(i)}
              onClick={() => setAt(i)}
            >
              <div className="notify-pair">
                {channels.map(c => (
                  <span
                    key={c}
                    className={`is-${c}`}
                    style={{ height: `${d[c] ? Math.max(2, (d[c] / top) * 100) : 0}%` }}
                  />
                ))}
              </div>
              <span className="label">{(daily.length - 1 - i) % every === 0 ? day(d.day) : ''}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-6">
        <List
          from={{ data: byEvent }}
          rowKey={r => r.event}
          empty={_('No message yet.')}
          columns={[
            [_('Kind of news'), r => r.label],
            ['Telegram', r => r.telegram],
            ['Zalo', r => r.zalo],
            [_('Failed'), r => r.failed || ''],
            [_('Waiting'), r => r.waiting || '']
          ]}
        />
      </div>
    </Panel>
  );
}

export default function Notify() {
  const { config, error, version, saved } = useSettings();
  const [range, setRange] = React.useState('30');
  const info = useLoad(`/saas/admin/notify?range=${range}`);
  if (!config || !info.data)
    return (
      <SettingPage title={_('Notifications')}>
        <p role="status" className="text-sm">
          {(error ?? info.error)?.message ?? _('Loading…')}
        </p>
      </SettingPage>
    );
  const p = { config, saved };
  return (
    <SettingPage title={_('Notifications')}>
      <div key={version} className="space-y-6">
        <Channel
          channel="telegram"
          p={p}
          done={info.reload}
          note={_(
            'In Telegram, open @BotFather, send /newbot and copy the token. For a group, add the bot to it and send /start there.'
          )}
        />
        <Channel
          channel="zalo"
          p={p}
          done={info.reload}
          note={_('In Zalo, find "Zalo Bot Manager", create a bot and copy the token it sends you.')}
        />
        <Email p={p} />
        <Events p={p} events={info.data.events} />
      </div>
      <Stats info={info.data} range={range} setRange={setRange} limit={config.zaloMonthlyLimit} />
      <Panel
        title={_('Latest messages')}
        note={_('Message texts are deleted after 30 days. The counts stay.')}
        actions={
          <Action variant="ghost" run={info.reload}>
            {_('Refresh')}
          </Action>
        }
      >
        <List
          from={{ data: info.data.recent }}
          empty={_('No message yet.')}
          columns={[
            [_('Time'), r => <span className="whitespace-nowrap">{date(r.at, true)}</span>],
            [_('Kind of news'), r => r.label],
            [
              _('To'),
              r => (
                <>
                  {r.to}
                  <br />
                  <span className="text-xs text-muted-foreground">{names[r.channel]}</span>
                </>
              )
            ],
            [
              _('Message'),
              r => <span className="whitespace-pre-line">{r.body.split('\n').slice(0, 2).join('\n')}</span>
            ],
            [
              _('Status'),
              r => (
                <>
                  <Status value={r.status} />
                  {r.error && <span className="mt-1 block max-w-xs text-xs">{r.error}</span>}
                </>
              )
            ],
            [
              '',
              r =>
                r.status === 'failed' &&
                r.body &&
                r.event !== 'test' && (
                  <Action
                    done={_('It will be sent again in a moment')}
                    run={async () => {
                      await api('POST', '/saas/admin/notify/retry', { id: r.id });
                      await info.reload();
                    }}
                  >
                    {_('Send again')}
                  </Action>
                )
            ]
          ]}
        />
      </Panel>
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
