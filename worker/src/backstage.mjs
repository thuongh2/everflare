// One Durable Object does what the two child processes do on a machine: handle events and run the timed jobs.
// A machine looks every few seconds whether something is due. Here that would keep the database awake day and night, so
// this object works, asks "when is the next thing due?", sets its alarm for that moment and sleeps.
// It is woken earlier by every request that changed something (`ring`). This also replaces `LISTEN new_event`,
// which needs a connection that stays open.
import { DurableObject } from 'cloudflare:workers';
import { Cron } from 'croner';
import { EventStorage } from '@core/lib/event/EventStorage.js';
import { callSubscribers } from '@core/lib/event/callSubscibers.js';
import { loadSubscribers } from '@core/lib/event/loadSubscribers.js';
import { WILDCARD_EVENT } from '@core/lib/event/subscriber.js';
import { getEnabledJobs } from '@core/lib/cronjob/jobManager.js';
import { runJob } from '@core/lib/cronjob/runJob.js';
import { pool } from '@core/lib/postgres/connection.js';
import { refreshSetting } from '@core/modules/setting/services/setting.js';
import { schema } from '../.gen/files.mjs';
import { boot, modules } from './boot.mjs';
import { KEYS } from './edge.mjs';
import { install } from './install.mjs';
import { scope, settled } from './scope.mjs';
import { pickHome, use } from './setup.mjs';

const SECOND = 1000,
  MINUTE = 60 * SECOND,
  HOUR = 60 * MINUTE;
/** Waits when something is due but could not be done: a server that does not answer, for example. */
const RETRY = [5 * SECOND, 30 * SECOND, 2 * MINUTE, 5 * MINUTE, 15 * MINUTE, HOUR];
const next = (pattern, timezone, from = new Date()) => new Cron(pattern, { paused: true, timezone }).nextRun(from);
/** Daily jobs have a fixed time. All others only look for due work, so they run whenever this object is awake anyway. */
const daily = job => {
  const a = next(job.schedule);
  return a && next(job.schedule, undefined, a) - a >= 6 * HOUR;
};

/** Run a job and say whether it failed; EverShop itself only writes the error to the log. */
async function doJob(j) {
  let failed = null;
  await runJob(j, {
    refreshSettings: refreshSetting,
    importJob: file => globalThis.__load(file),
    logError: e => {
      failed = e;
      console.error(`Job ${j.name}:`, e);
    }
  });
  return failed;
}
/** How many failures in a row before a person is told. One is often a gateway that was slow for a moment. A daily job tells at once. */
const TELL_AFTER = 4;

/** Work that was just made and nobody has looked at yet. */
const FRESH = new Set(['event', 'notify_new', 'flow_event']);

let since = 0;
/** For the workflow queue, which on a machine stays open and keeps its own clock: did this cron line pass since the last look? */
globalThis.__evershopWorker = {
  due: (pattern, timezone) => {
    const t = next(pattern, timezone, new Date(since));
    return t && t <= Date.now();
  }
};
let subscribers;

export class Backstage extends DurableObject {
  #busy = false;
  #again = false;
  #swept = 0;
  #installing;
  #failed;
  /** Asked by every Worker instance when it starts: the keys, the address, and that the tables fit this version. */
  async open(origin) {
    let keys = await this.ctx.storage.get('keys');
    if (!keys) {
      keys = Object.fromEntries(
        KEYS.map(k => [
          k,
          Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('')
        ])
      );
      await this.ctx.storage.put('keys', keys);
    }
    const known = await this.ctx.storage.get('home'),
      home = pickHome(this.env, known, origin);
    if (!home) return { error: 'waiting' };
    if (home !== known) await this.ctx.storage.put('home', home);
    use(this.env, { keys, home });
    if ((await this.ctx.storage.get('schema')) !== schema) {
      if (this.#failed && Date.now() - this.#failed.at < 5000) return { error: this.#failed.code };
      try {
        await (this.#installing ??= this.#install().finally(() => {
          this.#installing = undefined;
        }));
      } catch (e) {
        console.error('Setup:', e.code, e.message);
        this.#failed = { code: e.code ?? 'failed', at: Date.now() };
        return { error: this.#failed.code };
      }
    }
    return { keys, home };
  }
  async #install() {
    const { created } = await scope.run({ env: this.env, ctx: this.ctx }, () => install(this.env));
    await this.ctx.storage.put('schema', schema);
    console.log(created ? 'Store created' : 'Tables are up to date');
    await this.#wake(Date.now() + SECOND);
  }
  #run = work =>
    scope.run({ env: this.env, ctx: this.ctx }, async () => {
      try {
        const r = await this.open();
        if (r.error) throw new Error(`The store is not ready: ${r.error}`);
        await boot();
        return await work();
      } finally {
        const s = scope.getStore();
        await settled(s);
        s.pool?.end().catch(() => {});
      }
    });
  async #wake(at) {
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > at) await this.ctx.storage.setAlarm(at);
  }

  /** Rung after a change. Answers at once; the alarm does the work, so nobody waits for an email to be sent. */
  async ring() {
    if (this.#busy) {
      this.#again = true;
      return;
    }
    if (await this.ctx.storage.get('tries')) await this.ctx.storage.delete('tries');
    await this.#wake(Date.now() + SECOND); // One second gathers the requests of one click.
  }
  /** Cron Trigger, hourly: only makes sure that an alarm is set. Does not touch the database. */
  async check() {
    if (!this.#busy) await this.#wake(Date.now() + 24 * HOUR);
    if (!(await this.ctx.storage.get('last'))) await this.ring();
  }

  async alarm() {
    if (this.#busy) {
      this.#again = true;
      return;
    }
    this.#busy = true;
    let at,
      why = 'error';
    try {
      const last = (await this.ctx.storage.get('last')) ?? {},
        now = Date.now();
      since = last[''] ?? now - MINUTE;
      const jobs = await this.#run(async () => {
        await this.#events();
        const all = getEnabledJobs();
        // Daily jobs that come within half an hour run now, so the database is woken once instead of three times.
        return all.filter(j => {
          if (!daily(j)) return next(j.schedule, undefined, new Date(last[j.name] ?? 0)) <= now;
          last[j.name] ??= now;
          return next(j.schedule, undefined, new Date(last[j.name])) <= now + 30 * MINUTE;
        });
      });
      await Promise.all(
        jobs.map(async j =>
          this.#count(j.name, await this.#run(() => doJob(j)).catch(e => e), daily(j) ? 1 : TELL_AFTER)
        )
      );
      for (const j of jobs)
        last[j.name] = daily(j) ? Math.max(now, +next(j.schedule, undefined, new Date(last[j.name]))) : now;
      last[''] = now;
      await this.ctx.storage.put('last', last);
      // One piece of work may make the next: a workflow sends a notification, a parcel that moved raises an event.
      let list;
      for (let round = 0; round < 5; round++) {
        list = await this.#run(async () => {
          await this.#events();
          return this.#due(last);
        });
        if (!list.some(d => FRESH.has(d.name))) break;
        const quick = await this.#run(async () =>
          getEnabledJobs().filter(j => !daily(j) && j.schedule.trim().split(/\s+/).length === 6)
        );
        for (const j of quick) await this.#run(() => doJob(j)).catch(e => console.error(`Job ${j.name}:`, e));
      }
      ({ at, name: why } = list.reduce((a, b) => (b.at < a.at ? b : a)));
      await this.#count('việc chạy nền', null);
    } catch (e) {
      console.error('Backstage:', e);
      at = new Date(0);
      await this.#count('việc chạy nền', e);
    } finally {
      this.#busy = false;
    }
    const soon = Date.now() + 2 * SECOND;
    if (this.#again) {
      this.#again = false;
      at = new Date(soon);
      why = 'new changes';
    } else if (at < soon) {
      const tries = (await this.ctx.storage.get('tries')) ?? 0;
      at = new Date(Date.now() + RETRY[Math.min(tries, RETRY.length - 1)]);
      await this.ctx.storage.put('tries', tries + 1);
    } else if (await this.ctx.storage.get('tries')) await this.ctx.storage.delete('tries');
    await this.ctx.storage.setAlarm(+at + SECOND);
    console.log(`Backstage sleeps until ${at.toISOString()} (${why})`);
  }
  /** Counts failures in a row and tells ALERT_URL when something stays broken, and when it works again. */
  async #count(name, error, after = TELL_AFTER) {
    const key = `fails:${name}`,
      n = (await this.ctx.storage.get(key)) ?? 0;
    if (!error) {
      if (n) await this.ctx.storage.delete(key);
      if (n >= after) await this.#tell(`${name}: chạy lại bình thường.`);
      return;
    }
    await this.ctx.storage.put(key, n + 1);
    if (n + 1 === after)
      await this.#tell(`${name}: lỗi ${n + 1} lần liên tiếp. ${String(error?.message ?? error).slice(0, 300)}`);
  }
  /** Any address that takes JSON: Slack reads `text`, Discord `content`, Telegram's sendMessage `text`. Must not need the database. */
  async #tell(message) {
    if (!this.env.ALERT_URL) return;
    const text = `[${process.env.EVERSHOP_HOME_URL}] ${message}`;
    try {
      const r = await fetch(this.env.ALERT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, content: text }),
        signal: AbortSignal.timeout(10000)
      });
      if (!r.ok) console.error(`Alert not delivered: ${r.status}`);
    } catch (e) {
      console.error('Alert not delivered:', e.name);
    }
  }
  /** For /healthz: an alarm is set, it is not long overdue, and the last tries did not all fail. */
  async well() {
    const at = await this.ctx.storage.getAlarm();
    if (at === null && !this.#busy) await this.ring();
    return (
      (at === null || at > Date.now() - 15 * MINUTE) &&
      ((await this.ctx.storage.get('fails:việc chạy nền')) ?? 0) < TELL_AFTER
    );
  }

  /** Everything that has a time: EverShop's own tables, the daily jobs, and what the extension knows. */
  async #due(last) {
    const poll = Number(this.env.POLL_MINUTES) || 5;
    const {
      rows: [t]
    } = await pool.query(`SELECT
      (SELECT now() FROM event WHERE status = 'pending' LIMIT 1) AS event,
      (SELECT min(d.next_attempt_at) FROM webhook_delivery d JOIN webhook w USING (webhook_id) WHERE d.status = 'pending' AND w.enabled) AS webhook,
      (SELECT now() + interval '15 minutes' FROM webhook_delivery WHERE status = 'sending' LIMIT 1) AS webhook_stuck,
      (SELECT min(now() + LEAST(interval '12 hours', GREATEST(interval '15 minutes', (now() - created_at) / 2))) FROM "order" WHERE payment_method IN ('stripe','paypal') AND payment_status IN ('pending','stripe_failed') AND status <> 'canceled' AND placed_at IS NULL AND created_at > now() - interval '7 days') AS card_payment`);
    const list = Object.entries(t)
      .filter(([, at]) => at)
      .map(([name, at]) => ({ name, at: new Date(at) }));
    for (const j of getEnabledJobs())
      if (daily(j)) list.push({ name: j.name, at: next(j.schedule, undefined, new Date(last[j.name] ?? Date.now())) });
    const more =
      globalThis.__has('/app/extensions/vn-saas/dist/services/due.js') &&
      (await globalThis.__load('/app/extensions/vn-saas/dist/services/due.js'));
    if (more) list.push(...(await more.due({ poll, next })));
    list.push({ name: 'nothing planned', at: new Date(Date.now() + 24 * HOUR) });
    return list;
  }
  async #events() {
    subscribers ??= await loadSubscribers(modules());
    const storage = new EventStorage(pool);
    await storage.markStuckAsFailed();
    for (let list; (list = await storage.claimBatch(10)).length;) {
      await refreshSetting();
      await Promise.all(
        list.map(async e => {
          await callSubscribers(
            subscribers.filter(s => s.event === e.name || s.event === WILDCARD_EVENT).map(s => s.subscriber),
            e.data,
            { name: e.name, uuid: e.uuid }
          );
          await storage.markDoneAndDelete(e.uuid);
        })
      );
    }
    if (Date.now() - ((await this.ctx.storage.get('cleaned')) ?? 0) > 6 * HOUR) {
      await pool.query('DELETE FROM session WHERE expire < now()');
      await this.ctx.storage.put('cleaned', Date.now());
    }
  }
  /** Counts attempts for limits longer than a minute, such as signing in. True: still allowed. */
  async allow(key, limit, windowMs) {
    const now = Date.now();
    // These counts live in an object of their own ("limits"), which has no alarm, so it cleans up while it is asked.
    if (now - this.#swept > HOUR) {
      this.#swept = now;
      for (const [k, v] of await this.ctx.storage.list({ prefix: 'limit:' }))
        if (v.until < now) await this.ctx.storage.delete(k);
    }
    const old = await this.ctx.storage.get(`limit:${key}`),
      is = old && old.until > now ? old : { n: 0, until: now + windowMs };
    is.n++;
    await this.ctx.storage.put(`limit:${key}`, is);
    return is.n <= limit;
  }
}
