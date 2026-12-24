import { createHash } from 'node:crypto';
import { Agent } from '@earendil-works/pi-agent-core';
import { fail, one, pool, rows, settings, text, uuid } from '../../lib/core.js';
import { adminPrompt, adminTools, reading } from './adminTools.js';
import { aiReady, chosenModel } from './model.js';
import { shopPrompt, shopTools } from './shopTools.js';
import { result, storeApi } from './tools.js';

/** pi (@earendil-works/pi-agent-core) runs the model-and-tools loop. This file decides who may do what, and stores the conversation. */
const STEPS = { admin: 15, shop: 6 };
const KEEP = { admin: 60, shop: 24 }; // messages sent to the model; older ones stay stored
const WAITING = 'Waiting for the staff member to approve this in the chat. It has NOT been done.';
const DECLINED = 'The staff member did not approve this. It was NOT done. Do not try it again unless they ask.';
const roleOf = roles => (roles === '*' ? '*' : roles.split(','));
const allowed = (tool, roles) => roles === '*' || roles.includes(tool.route);

/** ---------- Conversations ---------- */
export const ownerOf = sessionId => createHash('sha256').update(String(sessionId)).digest('hex');
const mine = who =>
  who.kind === 'admin'
    ? [`kind = 'admin' AND admin_user_id = $1`, who.user.admin_user_id]
    : [`kind = 'shop' AND owner = $1`, who.owner];
const find = async (who, id) => {
  const [where, me] = mine(who);
  return (
    (await one(pool, `SELECT * FROM ai_conversation WHERE ${where} AND uuid = $2`, [me, uuid(id)])) ??
    fail(404, 'NOT_FOUND')
  );
};
export const listConversations = who => {
  const [where, me] = mine(who);
  return rows(
    pool,
    `SELECT uuid AS id, title, updated_at AS "at" FROM ai_conversation WHERE ${where} ORDER BY updated_at DESC LIMIT 30`,
    [me]
  );
};
export async function getConversation(who, id) {
  const c = await find(who, id);
  return { id: c.uuid, items: view(c), pending: c.pending.map(({ id: i, text: t }) => ({ id: i, text: t })) };
}
export async function deleteConversation(who, id) {
  const c = await find(who, id);
  await pool.query('DELETE FROM ai_conversation WHERE conversation_id = $1', [c.conversation_id]);
}

const toolsFor = kind => (kind === 'admin' ? adminTools : shopTools);
const labelOf = (kind, name) => toolsFor(kind).find(t => t.name === name)?.label ?? name;
const words = content =>
  typeof content === 'string'
    ? content
    : content
        .filter(c => c.type === 'text')
        .map(c => c.text)
        .join('');
/** What the chat window draws: only words and real results, never the model's hidden reasoning or raw tool data. */
function view(c) {
  const waiting = new Set(c.pending.map(p => p.id));
  return c.messages.flatMap(m => {
    if (m.role === 'user') return [{ role: 'user', text: m.shown ?? words(m.content) }];
    if (m.role === 'assistant') return words(m.content) ? [{ role: 'assistant', text: words(m.content) }] : [];
    if (m.role === 'toolResult')
      return [step(c.kind, m.toolCallId, m.toolName, m.isError, m.details, waiting.has(m.toolCallId))];
    return [];
  });
}
const step = (kind, id, name, isError, details, waiting) => ({
  role: 'step',
  id,
  label: labelOf(kind, name),
  state: waiting ? 'waiting' : details?.declined ? 'declined' : isError ? 'failed' : 'done',
  ...(details ?? {})
});

/** One run at a time per conversation; a crashed run frees itself after five minutes. */
const claim = async c =>
  (await one(
    pool,
    `UPDATE ai_conversation SET busy_until = now() + interval '5 minutes' WHERE conversation_id = $1 AND busy_until < now() RETURNING *`,
    [c.conversation_id]
  )) ?? fail(409, 'AI_BUSY', 'The assistant is still answering');
const store = (c, more = '') =>
  pool.query(
    `UPDATE ai_conversation SET messages = $2, pending = $3, updated_at = now()${more} WHERE conversation_id = $1`,
    [c.conversation_id, JSON.stringify(c.messages), JSON.stringify(c.pending)]
  );
const release = c => store(c, `, busy_until = '-infinity'`);

/** ---------- Limits ---------- */
const recent = new Map();
/** Shoppers only: 15 messages in 10 minutes per browser and 40 per address, and a daily total for the whole shop. */
async function limitShopper(owner, ip) {
  const now = Date.now();
  if (recent.size > 5000) for (const [k, list] of recent) if (list.at(-1) < now - 600e3) recent.delete(k);
  for (const [key, max] of [
    [`s${owner}`, 15],
    [`i${ip}`, 40]
  ]) {
    const list = (recent.get(key) ?? []).filter(t => t > now - 600e3);
    if (list.length >= max) fail(429, 'AI_TOO_MANY', 'Too many messages. Try again in a few minutes');
    recent.set(key, [...list, now]);
  }
}
async function count(kind) {
  const cap = kind === 'shop' ? settings().aiShopDailyLimit : 1e9;
  const ok = await one(
    pool,
    `INSERT INTO ai_usage AS u (day, kind, messages) SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, $1, 1 WHERE $2 > 0 ON CONFLICT (day, kind) DO UPDATE SET messages = u.messages + 1 WHERE u.messages < $2 RETURNING messages`,
    [kind, cap]
  );
  if (!ok) fail(429, 'AI_DAILY_LIMIT', 'The assistant has reached its limit for today');
}
export const usage = () =>
  rows(
    pool,
    `SELECT to_char(day, 'YYYY-MM-DD') AS day, kind, messages, tokens::float8 AS tokens, cost::float8 AS cost FROM ai_usage WHERE day > now() - interval '30 days' ORDER BY day DESC, kind`
  );

/** ---------- Running ---------- */
/** Recent messages only, starting at a person's message so no tool result is left without its call. */
function tail(messages, keep) {
  if (messages.length <= keep) return messages;
  const start = messages.findIndex((m, i) => i >= messages.length - keep && m.role === 'user');
  return messages.slice(start < 0 ? messages.findLastIndex(m => m.role === 'user') : start);
}
const context = who => ({ api: storeApi(who.cookie), user: who.user, customer: who.customer });
const errorText = e => (e?.message ?? String(e)).slice(0, 400);
let override; // tests put pi's scripted model here
export const useModel = m => {
  override = m;
};

/** A customer's note is in this conversation. It may try to give the assistant orders, so from here on every change needs a click. */
const readNote = c =>
  c.messages.some(
    m => m.toolName === 'order_details' && m.content.some(part => part.text?.includes('"customer_note":"'))
  );

async function loop(c, who, emit, signal, prompt) {
  const { model, stream } = override ?? chosenModel();
  const roles = who.kind === 'admin' ? roleOf(who.roles) : '*';
  const tools = toolsFor(who.kind).filter(t => who.kind === 'shop' || allowed(t, roles));
  const ctx = context(who);
  const old = c.messages.slice(0, c.messages.length - tail(c.messages, KEEP[who.kind]).length);
  let steps = 0;
  const agent = new Agent({
    initialState: {
      model,
      systemPrompt: who.kind === 'admin' ? adminPrompt(who) : shopPrompt(who),
      messages: c.messages.slice(old.length),
      tools: tools.map(t => ({
        name: t.name,
        label: t.label,
        description: t.description,
        parameters: t.parameters,
        execute: async (_, args) => t.run(args, ctx)
      }))
    },
    streamFn: stream,
    sessionId: c.uuid,
    toolExecution: 'sequential',
    identity: null,
    beforeToolCall: async ({ toolCall, args }) => {
      const t = tools.find(x => x.name === toolCall.name);
      let risk;
      try {
        risk = await t.risk?.(args);
      } catch (e) {
        return { block: true, reason: errorText(e) };
      }
      if (!risk && who.kind === 'admin' && !reading(t) && readNote(c))
        risk = `Trong cuộc trò chuyện này có ghi chú của khách, nên cần bạn duyệt. ${t.label}: ${JSON.stringify(args)}`;
      if (!risk) return undefined;
      c.pending.push({ id: toolCall.id, name: t.name, args, text: risk });
      return { block: true, reason: WAITING, terminate: true };
    },
    finishTurn: async ({ message, toolResults }) => {
      if (['error', 'aborted'].includes(message.stopReason)) return undefined;
      if (c.pending.length) return { action: 'end' }; // wait for the person, even if other tools in this step ran
      if (++steps >= STEPS[who.kind] && toolResults.length) {
        emit({ type: 'limit' });
        return { action: 'end' };
      }
      return undefined;
    }
  });
  const abort = () => agent.abort();
  signal.addEventListener('abort', abort);
  let tokens = 0;
  let cost = 0;
  agent.subscribe(async e => {
    if (e.type === 'message_update' && e.assistantMessageEvent.type === 'text_delta')
      emit({ type: 'text', delta: e.assistantMessageEvent.delta });
    else if (e.type === 'tool_execution_start')
      emit({
        type: 'step',
        step: { role: 'step', id: e.toolCallId, label: labelOf(who.kind, e.toolName), state: 'running' }
      });
    else if (e.type === 'tool_execution_end')
      emit({
        type: 'step',
        step: step(
          who.kind,
          e.toolCallId,
          e.toolName,
          e.isError,
          e.result?.details,
          c.pending.some(p => p.id === e.toolCallId)
        )
      });
    else if (e.type === 'message_end') {
      if (e.message.role === 'assistant') {
        tokens += e.message.usage?.totalTokens ?? 0;
        cost += e.message.usage?.cost?.total ?? 0;
      }
      if (e.message.role === 'toolResult') {
        c.messages = old.concat(clean(agent.state.messages));
        await store(c);
      } // a finished change is remembered even if the server stops now
    }
  });
  try {
    if (prompt) await agent.prompt(prompt);
    else await agent.continue();
  } finally {
    signal.removeEventListener('abort', abort);
    c.messages = old.concat(clean(agent.state.messages));
    await pool.query(
      `UPDATE ai_usage SET tokens = tokens + $2, cost = cost + $3 WHERE kind = $1 AND day = (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`,
      [who.kind, Math.round(tokens), cost]
    );
  }
  if (agent.state.errorMessage && !signal.aborted) {
    console.error('AI model error:', agent.state.errorMessage);
    emit({
      type: 'error',
      code: 'AI_MODEL_FAILED',
      message: who.kind === 'admin' ? errorText(agent.state.errorMessage) : ''
    });
  }
}
/** The prompt is rebuilt on every run, and an answer that failed half-way is not part of the conversation. */
const clean = messages =>
  messages.filter(m => m.role !== 'system' && !(m.role === 'assistant' && m.stopReason === 'error'));

const finish = (c, emit) =>
  emit({ type: 'done', id: c.uuid, pending: c.pending.map(({ id, text: t }) => ({ id, text: t })) });

/** Checks happen before the stream starts, so the caller can still answer with a normal error. Returns the function that streams. */
export async function send(who, body) {
  if (!override && !aiReady()) fail(503, 'AI_NOT_CONFIGURED', 'The assistant is not set up yet');
  const message = text(body.message, 'message', who.kind === 'admin' ? 4000 : 800);
  if (who.kind === 'shop') await limitShopper(who.owner, who.ip);
  let c = body.conversation
    ? await find(who, body.conversation)
    : await one(
        pool,
        'INSERT INTO ai_conversation (kind, admin_user_id, owner, customer_id, title) VALUES ($1,$2,$3,$4,$5) RETURNING *',
        [
          who.kind,
          who.user?.admin_user_id ?? null,
          who.owner ?? null,
          who.customer?.customer_id ?? null,
          message.slice(0, 80)
        ]
      );
  c = await claim(c);
  try {
    await count(who.kind);
  } catch (e) {
    await release(c);
    throw e;
  }
  return async (emit, signal) => {
    try {
      // Writing something else instead of pressing a button means "no" to what was waiting.
      for (const p of c.pending) settle(c, p, DECLINED, { declined: true });
      c.pending = [];
      await loop(c, who, emit, signal, message);
    } finally {
      await release(c);
    }
    finish(c, emit);
  };
}
function settle(c, p, content, details, isError = false) {
  const m = c.messages.findLast(x => x.role === 'toolResult' && x.toolCallId === p.id);
  Object.assign(m, {
    content: typeof content === 'string' ? [{ type: 'text', text: content }] : content,
    details,
    isError
  });
}
/** Staff pressed a button on a waiting card. The stored arguments run, not anything the model says later. */
export async function answer(who, body) {
  const found = await find(who, body.conversation);
  const c = await claim(found);
  const p = c.pending.find(x => x.id === body.id);
  if (!p) {
    await release(c);
    fail(409, 'AI_ALREADY_ANSWERED', 'This was already answered');
  }
  return async (emit, signal) => {
    try {
      c.pending = c.pending.filter(x => x !== p);
      settle(
        c,
        p,
        body.approve === true
          ? 'Approved, but the result is unknown because the server stopped. Check before trying again.'
          : DECLINED,
        body.approve === true ? {} : { declined: true },
        body.approve === true
      );
      await store(c); // from here on this approval can never run twice
      if (body.approve === true) {
        const t = adminTools.find(x => x.name === p.name);
        try {
          if (!allowed(t, roleOf(who.roles))) fail(403, 'Unauthorized', 'Your role may not do this');
          const r = await t.run(p.args, context(who));
          settle(c, p, r.content, r.details);
        } catch (e) {
          settle(c, p, result(errorText(e)).content, { title: errorText(e) }, true);
        }
        await store(c);
      }
      emit({ type: 'step', step: view(c).findLast(i => i.id === p.id) });
      if (!c.pending.length) await loop(c, who, emit, signal, null);
    } finally {
      await release(c);
    }
    finish(c, emit);
  };
}

/** Cron: shoppers' chats are kept for 30 days, staff chats for 180. */
export const forgetOldChats = () =>
  pool.query(
    `DELETE FROM ai_conversation WHERE updated_at < now() - CASE kind WHEN 'shop' THEN interval '30 days' ELSE interval '180 days' END`
  );

/** Settings screen: does the model answer, and can it use tools? */
/** One question, one answer, no tools and no history. */
export async function ask(systemPrompt, prompt) {
  const { model, stream } = override ?? chosenModel();
  const out = await (
    await stream(
      model,
      { systemPrompt, messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] },
      { signal: AbortSignal.timeout(90e3) }
    )
  ).result();
  if (out.errorMessage || ['error', 'aborted'].includes(out.stopReason))
    fail(502, 'AI_MODEL_FAILED', errorText(out.errorMessage || 'AI không trả lời'));
  const said = out.content
    .filter(c => c.type === 'text')
    .map(c => c.text)
    .join('');
  return said.trim() ? said : fail(502, 'AI_MODEL_FAILED', 'AI trả lời trống');
}
export async function testModel() {
  const { model, stream } = override ?? chosenModel();
  let called = false;
  const agent = new Agent({
    initialState: {
      model,
      systemPrompt: 'Call the tool named ping once, then answer with the single word OK.',
      tools: [
        {
          name: 'ping',
          label: 'Ping',
          description: 'Test tool',
          parameters: { type: 'object', properties: {}, additionalProperties: false },
          execute: async () => {
            called = true;
            return result('pong');
          }
        }
      ]
    },
    streamFn: stream,
    identity: null,
    finishTurn: async () => (called ? { action: 'end' } : undefined)
  });
  const timer = setTimeout(() => agent.abort(), 45e3);
  try {
    await agent.prompt('Test');
  } finally {
    clearTimeout(timer);
  }
  if (agent.state.errorMessage) fail(502, 'AI_MODEL_FAILED', errorText(agent.state.errorMessage));
  if (!called)
    fail(502, 'AI_NO_TOOLS', 'The model answered but did not use the tool. Choose a model that supports tool calling');
  return { ok: true, model: model.id };
}
