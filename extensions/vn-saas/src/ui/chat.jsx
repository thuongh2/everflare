import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const errors = () => ({
  AI_NOT_CONFIGURED: _('The assistant is not set up yet.'),
  AI_OFF: _('The assistant is switched off.'),
  AI_BUSY: _('The assistant is still answering. Wait a moment.'),
  AI_TOO_MANY: _('Too many messages. Try again in a few minutes.'),
  AI_DAILY_LIMIT: _('The assistant has reached its limit for today.'),
  AI_ALREADY_ANSWERED: _('This was already answered.'),
  AI_MODEL_FAILED: _('The AI model did not answer. Try again.'),
  SESSION_REQUIRED: _('Reload the page and try again.'),
  Unauthorized: _('Your account may not do this. Ask an owner.')
});

/** Conversation state for both chats. `base` is the API address, for example /api/saas/admin/ai. */
export function useChat(base, storageKey) {
  const [items, setItems] = React.useState([]);
  const [pending, setPending] = React.useState([]);
  const [id, setId] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [note, setNote] = React.useState(null);
  const stopper = React.useRef(null);
  const remember = value => {
    setId(value);
    try {
      if (value) sessionStorage.setItem(storageKey, value);
      else sessionStorage.removeItem(storageKey);
    } catch {
      /* private window */
    }
  };

  const open = React.useCallback(
    async conversation => {
      setError(null);
      setNote(null);
      if (!conversation) {
        setItems([]);
        setPending([]);
        remember(null);
        return;
      }
      const response = await fetch(`${base}/conversations/${conversation}`);
      if (!response.ok) {
        setItems([]);
        setPending([]);
        remember(null);
        return;
      }
      const { data } = await response.json();
      setItems(data.items);
      setPending(data.pending);
      remember(data.id);
    },
    [base]
  );
  const resume = React.useCallback(() => {
    let last = null;
    try {
      last = sessionStorage.getItem(storageKey);
    } catch {
      /* private window */
    }
    if (last) open(last).catch(() => {});
  }, [open]);

  const on = event => {
    if (event.type === 'text')
      setItems(list => {
        const last = list.at(-1);
        return last?.role === 'assistant' && last.live
          ? [...list.slice(0, -1), { ...last, text: last.text + event.delta }]
          : [...list, { role: 'assistant', live: true, text: event.delta }];
      });
    else if (event.type === 'step')
      setItems(list =>
        list.some(i => i.id === event.step.id)
          ? list.map(i => (i.id === event.step.id ? event.step : i))
          : [...list.map(i => (i.live ? { ...i, live: false } : i)), event.step]
      );
    else if (event.type === 'limit') setNote(_('Stopped after many steps. Write "continue" to go on.'));
    else if (event.type === 'error')
      setError([errors()[event.code] ?? _('Something went wrong'), event.message].filter(Boolean).join(' '));
    else if (event.type === 'done') {
      setPending(event.pending);
      remember(event.id);
    }
  };
  async function request(path, body) {
    setBusy(true);
    setError(null);
    setNote(null);
    const control = new AbortController();
    stopper.current = control;
    try {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        signal: control.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (!response.ok) {
        const e = (await response.json().catch(() => ({}))).error ?? {};
        throw new Error(errors()[e.code ?? e.message] ?? e.message ?? _('Something went wrong'));
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let rest = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (rest + value).split('\n\n');
        rest = parts.pop();
        for (const part of parts) if (part.startsWith('data: ')) on(JSON.parse(part.slice(6)));
      }
      return true;
    } catch (e) {
      if (e.name === 'AbortError') setNote(_('Stopped. Finished steps stay done.'));
      else setError(e instanceof TypeError ? _('Could not reach the store. Check your connection.') : e.message);
      return e.name === 'AbortError';
    } finally {
      setBusy(false);
      setItems(list =>
        list.map(i => (i.live ? { ...i, live: false } : i.state === 'running' ? { ...i, state: 'failed' } : i))
      );
    }
  }
  const send = async (message, extra) => {
    setPending([]);
    setItems(list => [
      ...list.map(i => (i.state === 'waiting' ? { ...i, state: 'declined' } : i)),
      { role: 'user', text: message }
    ]);
    const ok = await request('/chat', { message, conversation: id ?? undefined, ...extra });
    if (!ok) setItems(list => (list.at(-1)?.role === 'user' ? list.slice(0, -1) : list));
    return ok;
  };
  const answer = (pendingId, approve) => request('/answer', { conversation: id, id: pendingId, approve });
  return { items, pending, id, busy, error, note, open, resume, send, answer, stop: () => stopper.current?.abort() };
}

const icons = {
  running: null,
  done: 'M5 10.5l3.5 3.5L15 7',
  failed: 'M6 6l8 8M14 6l-8 8',
  declined: 'M5 10h10',
  waiting: 'M10 6v4l2.5 2M3 10a7 7 0 1 0 14 0a7 7 0 1 0-14 0'
};
export function Step({ step, children }) {
  const state = {
    running: _('Working'),
    done: _('Done'),
    failed: _('Failed'),
    declined: _('Not done'),
    waiting: _('Needs your approval')
  }[step.state];
  return (
    <div className={`ai-step is-${step.state}`}>
      <div className="ai-step__head">
        {step.state === 'running' ? (
          <span className="ai-spin" aria-hidden="true" />
        ) : (
          <svg
            viewBox="0 0 20 20"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={icons[step.state]} />
          </svg>
        )}
        <span>{step.label}</span>
        {step.state !== 'done' && <span className="ai-step__state">{state}</span>}
      </div>
      {step.title && step.state !== 'waiting' && <p className="ai-step__title">{step.title}</p>}
      {children}
      {step.link && step.state === 'done' && (
        <a className="ai-step__link" href={step.link[0]}>
          {step.link[1]}
        </a>
      )}
    </div>
  );
}

/** Text box. Enter sends, Shift+Enter makes a new line, and Enter that finishes a Vietnamese word does neither. */
export function Composer({ busy, onSend, onStop, placeholder, maxLength, autoFocus }) {
  const [value, setValue] = React.useState('');
  const box = React.useRef(null);
  React.useEffect(() => {
    if (autoFocus) box.current?.focus();
  }, []);
  React.useEffect(() => {
    const b = box.current;
    b.style.height = 'auto';
    b.style.height = `${Math.min(b.scrollHeight, 160)}px`;
  }, [value]);
  const go = async () => {
    const text = value.trim();
    if (!text || busy) return;
    setValue('');
    if (!(await onSend(text))) setValue(v => v || text);
  };
  return (
    <form
      className="ai-composer"
      onSubmit={e => {
        e.preventDefault();
        go();
      }}
    >
      <textarea
        ref={box}
        rows={1}
        aria-label={placeholder}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={e => setValue(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            go();
          }
        }}
      />
      {busy ? (
        <button type="button" onClick={onStop} aria-label={_('Stop')}>
          <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
            <rect x="5" y="5" width="10" height="10" rx="1.5" />
          </svg>
        </button>
      ) : (
        <button type="submit" disabled={!value.trim()} aria-label={_('Send')}>
          <svg
            viewBox="0 0 20 20"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 16V4M5 9l5-5 5 5" />
          </svg>
        </button>
      )}
    </form>
  );
}
/** Keeps the newest line in view while text streams in, unless the reader scrolled up. */
export function useFollow(dep) {
  const ref = React.useRef(null);
  const stick = React.useRef(true);
  React.useEffect(() => {
    const b = ref.current;
    if (b && stick.current) b.scrollTop = b.scrollHeight;
  }, [dep]);
  return {
    ref,
    onScroll: e => {
      const b = e.currentTarget;
      stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60;
    }
  };
}
