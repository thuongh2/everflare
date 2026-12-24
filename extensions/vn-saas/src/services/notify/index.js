import { fail, integer, one, pool, rows, settings, tx } from '../../lib/core.js';
import { CHANNELS, channelReady, ChannelError, findChats, sendText } from './channels.js';
import { EVENTS } from './events.js';

const BACKOFF = [60, 300, 1800, 7200];
const known = channel =>
  Object.hasOwn(CHANNELS, channel ?? '') ? channel : fail(400, 'INVALID_INPUT', 'channel must be telegram or zalo');

/** Turn events into messages for the people chosen in the settings. An event nobody wants is only ticked off. */
async function queue() {
  const s = settings();
  const ready = Object.keys(CHANNELS).filter(channelReady);
  for (const e of await rows(pool, 'SELECT * FROM notify_event WHERE done_at IS NULL ORDER BY event_id LIMIT 200')) {
    // After a long stop, yesterday's news is not sent.
    const wanted =
      Date.now() - e.created_at < 864e5 && EVENTS[e.event]
        ? ready.filter(c => s.notifyEvents[e.event]?.includes(c) && s[CHANNELS[c].chats].length)
        : [];
    const body = wanted.length ? await EVENTS[e.event].text(e.ref) : null;
    await tx(async c => {
      if (body)
        for (const channel of wanted)
          for (const chat of s[CHANNELS[channel].chats]) {
            await c.query(
              'INSERT INTO notify_message (event_id, event, channel, chat_id, chat_name, body) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
              [e.event_id, e.event, channel, chat.id, chat.name, body]
            );
          }
      await c.query('UPDATE notify_event SET done_at = now() WHERE event_id = $1', [e.event_id]);
    });
  }
}

async function deliver(m) {
  try {
    await sendText(m.channel, m.chat_id, m.body);
    await pool.query(`UPDATE notify_message SET status = 'sent', sent_at = now(), error = NULL WHERE message_id = $1`, [
      m.message_id
    ]);
    return null;
  } catch (e) {
    if (!(e instanceof ChannelError)) throw e;
    const wait = e.retry && m.attempts <= BACKOFF.length ? Math.max(e.retry, BACKOFF[m.attempts - 1]) : null;
    await pool.query(
      `UPDATE notify_message SET status = $2, error = $3, next_at = now() + make_interval(secs => $4) WHERE message_id = $1`,
      [m.message_id, wait ? 'queued' : 'failed', e.message, wait ?? 0]
    );
    return e;
  }
}
async function flush(channel) {
  for (let i = 0; i < 40; i++) {
    // Taking a message also sets when it is tried again, in case this process stops half way.
    const m = await one(
      pool,
      `UPDATE notify_message SET status = 'sending', attempts = attempts + 1, next_at = now() + interval '3 minutes' WHERE message_id =
      (SELECT message_id FROM notify_message WHERE channel = $1 AND status IN ('queued','sending') AND next_at <= now() ORDER BY message_id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`,
      [channel]
    );
    if (!m) return;
    const e = await deliver(m);
    // The service is down or asks for a pause: leave the rest for the next round.
    if (e?.retry) {
      await pool.query(
        `UPDATE notify_message SET next_at = GREATEST(next_at, now() + make_interval(secs => $2)) WHERE channel = $1 AND status = 'queued'`,
        [channel, e.retry]
      );
      return;
    }
  }
}
/** Cron, every 10 seconds. */
export async function processNotifications() {
  await queue();
  await Promise.all(Object.keys(CHANNELS).filter(channelReady).map(flush));
}

/** ---------- Admin ---------- */
const readable = e => {
  if (e instanceof ChannelError) fail(502, 'BOT_FAILED', e.message);
  throw e;
};
export const findRecipients = body => findChats(known(body.channel)).catch(readable);
/** Sends a test to every chosen person at once. It is logged, because it counts toward the bot's quota too. */
export async function testChannel(body) {
  const channel = known(body.channel);
  const chats = settings()[CHANNELS[channel].chats];
  if (!channelReady(channel)) fail(400, 'BOT_NOT_CONFIGURED', 'Enter the bot token first');
  if (!chats.length) fail(400, 'NO_RECIPIENT', 'Choose who receives the messages first');
  let error = null;
  for (const chat of chats) {
    const m = await one(
      pool,
      `INSERT INTO notify_message (event, channel, chat_id, chat_name, body, status, attempts, next_at) VALUES ('test',$1,$2,$3,$4,'sending',99, now() + interval '3 minutes') RETURNING *`,
      [channel, chat.id, chat.name, 'Tin thử từ cửa hàng. Kênh thông báo đã hoạt động.']
    );
    error = (await deliver(m)) ?? error;
  }
  if (error) readable(error);
  return { sent: chats.length };
}
export async function retryMessage(body) {
  const r = await pool.query(
    `UPDATE notify_message SET status = 'queued', attempts = 0, next_at = now(), error = NULL WHERE message_id = $1 AND status = 'failed' AND body <> ''`,
    [integer(body.id, 'id', 1, Number.MAX_SAFE_INTEGER)]
  );
  if (!r.rowCount) fail(409, 'NOT_FAILED', 'This message was already sent again');
  return { ok: true };
}

const VN = `AT TIME ZONE 'Asia/Ho_Chi_Minh'`;
/** Counts by Vietnamese calendar day. A message counts on the day it was made; retries do not count twice. */
export async function notifyInfo(range) {
  const days = { 7: 7, 30: 30, 90: 90 }[range ?? 30] ?? fail(400, 'INVALID_INPUT', 'range must be 7, 30 or 90');
  const first = `((now() ${VN})::date - ${days - 1})`;
  const [daily, byEvent, month, recent] = await Promise.all([
    rows(
      pool,
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day, count(*) FILTER (WHERE m.channel = 'telegram')::int AS telegram, count(*) FILTER (WHERE m.channel = 'zalo')::int AS zalo
      FROM generate_series(${first}::timestamp, (now() ${VN})::date, interval '1 day') d(day) LEFT JOIN notify_message m ON m.status = 'sent' AND (m.created_at ${VN})::date = d.day::date GROUP BY 1 ORDER BY 1`
    ),
    rows(
      pool,
      `SELECT event, count(*) FILTER (WHERE status = 'sent' AND channel = 'telegram')::int AS telegram, count(*) FILTER (WHERE status = 'sent' AND channel = 'zalo')::int AS zalo,
      count(*) FILTER (WHERE status = 'failed')::int AS failed, count(*) FILTER (WHERE status IN ('queued','sending'))::int AS waiting FROM notify_message WHERE (created_at ${VN})::date >= ${first} GROUP BY event ORDER BY count(*) DESC, event`
    ),
    one(
      pool,
      `SELECT count(*) FILTER (WHERE channel = 'telegram')::int AS telegram, count(*) FILTER (WHERE channel = 'zalo')::int AS zalo FROM notify_message WHERE status = 'sent' AND sent_at >= date_trunc('month', now() ${VN}) ${VN}`
    ),
    rows(
      pool,
      `SELECT message_id::float8 AS id, event, channel, chat_name AS "to", body, status, error, created_at AS at FROM notify_message ORDER BY message_id DESC LIMIT 50`
    )
  ]);
  const label = e => EVENTS[e]?.label ?? (e === 'workflow' ? 'Workflow' : 'Tin thử');
  return {
    events: Object.entries(EVENTS).map(([key, e]) => ({ key, label: e.label })),
    daily,
    month,
    byEvent: byEvent.map(r => ({ ...r, label: label(r.event) })),
    recent: recent.map(r => ({ ...r, label: label(r.event) }))
  };
}
/** Cron: message texts hold customer names, so they go after 30 days. The counts stay for about a year. */
export async function forgetOldMessages() {
  await pool.query(`UPDATE notify_message SET body = '' WHERE body <> '' AND created_at < now() - interval '30 days'`);
  await pool.query(`DELETE FROM notify_message WHERE created_at < now() - interval '400 days'`);
  await pool.query(`DELETE FROM notify_event WHERE done_at < now() - interval '30 days'`);
}
