import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Composer, Step, useChat, useFollow } from '../../../ui/chat.js';
import { plainText } from '../../../ui/plain.js';
import '../../../ui/ai.css';

const thumb = src => `/images?src=${encodeURIComponent(src)}&w=320&q=75`;

function Window({ close }) {
  const chat = useChat('/api/saas/ai', 'vn-ai-shop');
  const log = useFollow(chat.items);
  React.useEffect(() => {
    chat.resume();
    const key = e => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  return (
    <section className="ai-panel is-shop" role="dialog" aria-label={_('AI shopping assistant')}>
      <div className="ai-head">
        <h2>{_('AI shopping assistant')}</h2>
        <button
          type="button"
          className="ai-icon"
          aria-label={_('New conversation')}
          disabled={chat.busy}
          onClick={() => chat.open(null)}
        >
          <svg
            viewBox="0 0 20 20"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M10 4v12M4 10h12" />
          </svg>
        </button>
        <button type="button" className="ai-icon" aria-label={_('Close')} onClick={close}>
          <svg
            viewBox="0 0 20 20"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M5 5l10 10M15 5L5 15" />
          </svg>
        </button>
      </div>
      <div className="ai-log" ref={log.ref} onScroll={log.onScroll}>
        {chat.items.length === 0 && (
          <div>
            <p>{_('Hello! I can find shoes, help with sizes and put a pair in your cart.')}</p>
            <div className="ai-suggest">
              {[
                _('Running shoes under 1,300,000 ₫'),
                _('My foot is 25.5 cm long. Which size?'),
                _('How do returns work?')
              ].map(s => (
                <button key={s} type="button" onClick={() => chat.send(s)}>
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
              <div key={i} className="ai-text is-plain">
                {plainText(item.text, item.live)}
              </div>
            );
          return (
            <Step key={item.id} step={item}>
              {item.products?.length > 0 && (
                <div className="ai-products">
                  {item.products.map(p => (
                    <a key={p.url} href={p.url}>
                      {p.image && <img src={thumb(p.image)} alt="" loading="lazy" />}
                      <strong>{p.name}</strong>
                      {p.price}
                    </a>
                  ))}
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
      </div>
      <div className="ai-foot">
        <Composer
          autoFocus
          busy={chat.busy}
          onSend={t => chat.send(t)}
          onStop={chat.stop}
          maxLength={800}
          placeholder={_('Ask about shoes')}
        />
        <p>{_('You are talking to an AI, which can be wrong. Do not send card numbers or passwords.')}</p>
      </div>
    </section>
  );
}
export default function AiChat({ aiEnabled }) {
  const [open, setOpen] = React.useState(false);
  const keep = value => {
    setOpen(value);
    try {
      sessionStorage.setItem('vn-ai-shop-open', value ? '1' : '');
    } catch {
      /* private window */
    }
  };
  React.useEffect(() => {
    try {
      if (sessionStorage.getItem('vn-ai-shop-open') && window.innerWidth > 640) setOpen(true);
    } catch {
      /* private window */
    }
  }, []);
  if (!aiEnabled) return null;
  return open ? (
    <Window close={() => keep(false)} />
  ) : (
    <button type="button" className="ai-bubble" onClick={() => keep(true)}>
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 4h14v10H9l-4 3v-3H3z" />
      </svg>
      {_('Ask AI')}
    </button>
  );
}
export const layout = { areaId: 'body', sortOrder: 90 };
export const query = `query Query { aiEnabled: vnAiEnabled(kind: "shop") }`;
