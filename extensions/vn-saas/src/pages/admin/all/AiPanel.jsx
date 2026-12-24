import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import Markdown from 'react-markdown';
import { Composer, Step, useChat, useFollow } from '../../../ui/chat.js';
import { markdownPlugins, tidy } from '../../../ui/markdown.js';
import { date } from '../../../ui/kit.js';
import '../../../ui/ai.css';

/** Model output: no pictures, and links only inside this store, so text from a customer cannot send data elsewhere. */
const parts = {
  img: () => null,
  a: ({ href, children }) =>
    href?.startsWith('/') && !href.startsWith('//') ? <a href={href}>{children}</a> : <>{children}</>,
  table: ({ children }) => (
    <div className="ai-table">
      <table>{children}</table>
    </div>
  )
};
const Svg = ({ d }) => (
  <svg
    viewBox="0 0 20 20"
    width="18"
    height="18"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);

function History({ pick }) {
  const [list, setList] = React.useState(null);
  const load = () =>
    fetch('/api/saas/admin/ai/conversations')
      .then(r => r.json())
      .then(
        r => setList(r.data?.conversations ?? []),
        () => setList([])
      );
  React.useEffect(() => {
    load();
  }, []);
  if (!list) return <p className="ai-note">{_('Loading…')}</p>;
  if (!list.length) return <p className="ai-note">{_('No conversations yet.')}</p>;
  return (
    <ul className="ai-history">
      {list.map(c => (
        <li key={c.id}>
          <button type="button" onClick={() => pick(c.id)}>
            <strong>{c.title}</strong>
            <span>{date(c.at, true)}</span>
          </button>
          <button
            type="button"
            className="ai-icon"
            aria-label={`${_('Delete')}: ${c.title}`}
            onClick={async () => {
              await fetch(`/api/saas/admin/ai/conversations/${c.id}`, {
                method: 'DELETE',
                headers: { 'content-type': 'application/json' },
                body: '{}'
              });
              load();
            }}
          >
            <Svg d="M4 6h12M8 6V4h4v2M6 6l1 10h6l1-10" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function Panel({ close }) {
  const chat = useChat('/api/saas/admin/ai', 'vn-ai-staff');
  const [history, setHistory] = React.useState(false);
  const [ready, setReady] = React.useState(true);
  const log = useFollow(chat.items);
  React.useEffect(() => {
    chat.resume();
    fetch('/api/saas/admin/ai/conversations')
      .then(r => r.json())
      .then(
        r => setReady(r.data?.ready ?? false),
        () => {}
      );
    const key = e => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const send = text => {
    setHistory(false);
    return chat.send(text, { page: window.location.pathname });
  };
  const changed = !chat.busy && chat.items.some(i => i.changed && i.state === 'done');
  return (
    <aside className="ai-panel is-staff" aria-label={_('AI assistant')}>
      <div className="ai-head">
        <h2>{_('AI assistant')}</h2>
        <button
          type="button"
          className="ai-icon"
          aria-label={_('Earlier conversations')}
          aria-expanded={history}
          onClick={() => setHistory(h => !h)}
        >
          <Svg d="M10 5v5l3 2M10 3a7 7 0 1 1-6.5 4.5M3 3v4.5h4.5" />
        </button>
        <button
          type="button"
          className="ai-icon"
          aria-label={_('New conversation')}
          disabled={chat.busy}
          onClick={() => {
            setHistory(false);
            chat.open(null);
          }}
        >
          <Svg d="M10 4v12M4 10h12" />
        </button>
        <button type="button" className="ai-icon" aria-label={_('Close')} onClick={close}>
          <Svg d="M5 5l10 10M15 5L5 15" />
        </button>
      </div>
      <div className="ai-log" ref={log.ref} onScroll={log.onScroll}>
        {history ? (
          <History
            pick={id => {
              chat.open(id);
              setHistory(false);
            }}
          />
        ) : (
          <>
            {!ready && (
              <p>
                {_('Choose an AI model first.')}{' '}
                <a className="underline" href="/admin/setting/ai">
                  {_('Open AI settings')}
                </a>
              </p>
            )}
            {ready && chat.items.length === 0 && (
              <div>
                <p>
                  {_(
                    'Say what you need done. I look things up and do the work; for money, cancellations, refunds and e-invoices I ask you first.'
                  )}
                </p>
                <div className="ai-suggest">
                  {[
                    _('What needs doing today?'),
                    _('Which sizes are almost sold out?'),
                    _('Best sellers in the last 30 days'),
                    _('Create code TET10: 10% off orders from 1,000,000 ₫, until the end of next month')
                  ].map(s => (
                    <button key={s} type="button" onClick={() => send(s)}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {chat.items.map((item, i) => {
              if (item.role === 'user')
                return (
                  <div key={i} className="ai-user">
                    {item.text}
                  </div>
                );
              if (item.role === 'assistant')
                return (
                  <div key={i} className="ai-text">
                    <Markdown {...markdownPlugins} components={parts}>
                      {tidy(item.text, item.live)}
                    </Markdown>
                  </div>
                );
              const ask = item.state === 'waiting' && chat.pending.find(p => p.id === item.id);
              return (
                <Step key={item.id} step={item}>
                  {item.cards?.length > 0 && (
                    <div className="ai-cards">
                      {item.cards.map(c => (
                        <a key={c.href + c.title} href={c.href}>
                          <span>{c.title}</span>
                          <span>{c.note}</span>
                        </a>
                      ))}
                    </div>
                  )}
                  {ask && (
                    <div className="ai-ask" role="alert">
                      <p>{ask.text}</p>
                      <div>
                        <button
                          type="button"
                          className="is-yes"
                          disabled={chat.busy}
                          onClick={() => chat.answer(ask.id, true)}
                        >
                          {_('Yes, do it')}
                        </button>
                        <button type="button" disabled={chat.busy} onClick={() => chat.answer(ask.id, false)}>
                          {_('Do not do it')}
                        </button>
                      </div>
                    </div>
                  )}
                </Step>
              );
            })}
            {chat.busy && chat.items.at(-1)?.role === 'user' && (
              <p className="ai-note" role="status">
                {_('Thinking…')}
              </p>
            )}
            {chat.note && <p className="ai-note">{chat.note}</p>}
            {chat.error && (
              <p className="ai-error" role="alert">
                {chat.error}
              </p>
            )}
            {changed && (
              <p className="ai-note">
                {_('The page behind may show old data.')}{' '}
                <button type="button" className="underline" onClick={() => window.location.reload()}>
                  {_('Reload it')}
                </button>
              </p>
            )}
          </>
        )}
      </div>
      <div className="ai-foot">
        <Composer
          autoFocus
          busy={chat.busy}
          onSend={send}
          onStop={chat.stop}
          maxLength={4000}
          placeholder={_('Give the assistant a task')}
        />
        <p>{_('AI can be wrong. Check important figures.')}</p>
      </div>
    </aside>
  );
}

export default function AiPanel({ aiEnabled }) {
  const [open, setOpen] = React.useState(false);
  const button = React.useRef(null);
  const keep = value => {
    setOpen(value);
    try {
      sessionStorage.setItem('vn-ai-open', value ? '1' : '');
    } catch {
      /* private window */
    }
  };
  React.useEffect(() => {
    try {
      if (sessionStorage.getItem('vn-ai-open')) setOpen(true);
    } catch {
      /* private window */
    }
  }, []);
  if (!aiEnabled) return null;
  return (
    <>
      <button ref={button} type="button" className="ai-open" aria-expanded={open} onClick={() => keep(!open)}>
        <Svg d="M10 3l1.7 5.3L17 10l-5.3 1.7L10 17l-1.7-5.3L3 10l5.3-1.7z" />
        <span>{_('AI assistant')}</span>
      </button>
      {open && (
        <Panel
          close={() => {
            keep(false);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}
export const layout = { areaId: 'header', sortOrder: 25 };
export const query = `query Query { aiEnabled: vnAiEnabled(kind: "admin") }`;
