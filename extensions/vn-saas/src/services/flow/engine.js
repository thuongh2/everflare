import { error as logError } from '@evershop/evershop/lib/log';
import { PgBoss } from 'pg-boss';
import { one, pool, rows, tx } from '../../lib/core.js';
import { asAdmin } from '../ai/asAdmin.js';
import { ACTIONS, Final } from './actions.js';
import { load } from './catalog.js';
import { cronOf, decide, fill, find, secondsOf, waitText } from './definition.js';

const RUN = 'flow-run';
const CLOCK = 'flow-clock';
const TRIES = 3;
const SAME = 5;
const short = e => String(e?.message ?? e).slice(0, 480);

/** ---------- One run, from where it stands to its end or its next wait ---------- */
const note = (run, step, label, status, detail = null) =>
  one(
    pool,
    `INSERT INTO flow_step (run_id, node, label, status, detail, ended_at) VALUES ($1,$2,$3,$4::text,$5, CASE WHEN $4::text = 'running' THEN NULL ELSE now() END) RETURNING step_id`,
    [run.run_id, step.id, label, status, detail]
  );
const end = (run, status, error = null) =>
  pool.query('UPDATE flow_run SET status = $2, error = $3, finished_at = now(), resume_at = NULL WHERE run_id = $1', [
    run.run_id,
    status,
    error
  ]);

/**
 * Returns { after, tries } when the run has to go on later, or null when it ended.
 * `tries`: how often the current step already failed. `crashed`: an earlier job for this run died half way.
 */
export async function advance(runId, { tries = 0, crashed = false } = {}) {
  let failed = tries;
  // Taking the run by its status: a second job for it finds nothing to do.
  const run = await one(
    pool,
    `UPDATE flow_run r SET status = 'running' FROM flow f WHERE f.flow_id = r.flow_id AND r.run_id = $1 AND (r.status IN ('queued','waiting') OR (r.status = 'running' AND $2)) RETURNING r.*, f.active, f.run_as, f.name AS flow_name`,
    [runId, crashed]
  );
  if (!run) return null;
  if (!run.active) {
    await end(run, 'stopped', 'Luồng đã tắt');
    return null;
  }
  const { trigger, steps } = run.definition;
  let at = run.position ?? steps[0]?.id ?? null;
  while (at) {
    const found = find(steps, at);
    if (!found) break;
    const { step } = found;
    let { next } = found;
    const ctx = await load(trigger, run.ref);
    if (!ctx) {
      await end(run, 'stopped', 'Dữ liệu không còn');
      return null;
    }
    const data = { ...ctx.data, steps: run.vars };
    if (step.type === 'stop') {
      await note(run, step, 'Dừng', 'done');
      next = null;
    } else if (step.type === 'if') {
      const d = decide(step, trigger, data);
      next = (d.result ? step.yes : step.no)[0]?.id ?? next;
      await note(run, step, d.result ? 'Điều kiện: đúng' : 'Điều kiện: sai', 'done', d.detail);
    } else if (step.type === 'wait') {
      await note(run, step, waitText(step), 'done');
      // The place after the wait is saved together with the wait, so a restart neither waits twice nor skips it.
      await pool.query(
        `UPDATE flow_run SET position = $2::text, status = CASE WHEN $2::text IS NULL THEN 'done' ELSE 'waiting' END, resume_at = now() + make_interval(secs => $3), finished_at = CASE WHEN $2::text IS NULL THEN now() END WHERE run_id = $1`,
        [run.run_id, next, secondsOf(step)]
      );
      return next ? { after: secondsOf(step), tries: 0 } : null;
    } else {
      const got = await act(run, step, ctx, data, failed);
      if (got !== true) return got;
    }
    await pool.query('UPDATE flow_run SET position = $2, vars = $3 WHERE run_id = $1', [
      run.run_id,
      next,
      JSON.stringify(run.vars)
    ]);
    at = next;
    failed = 0;
  }
  await end(run, 'done');
  return null;
}
/** true: go on with the next step. Otherwise what `advance` returns. */
async function act(run, step, ctx, data, failed) {
  const action = ACTIONS[step.action];
  const giveUp = async why => {
    await end(run, 'failed', why);
    await pool.query(`SELECT notify_add('flow_failed', $1)`, [run.run_id]);
    return null;
  };
  const open = await one(
    pool,
    `SELECT step_id FROM flow_step WHERE run_id = $1 AND node = $2 AND status = 'running' ORDER BY step_id DESC LIMIT 1`,
    [run.run_id, step.id]
  );
  if (open) {
    await pool.query(
      `UPDATE flow_step SET status = 'failed', detail = 'Máy chủ dừng giữa chừng', ended_at = now() WHERE step_id = $1`,
      [open.step_id]
    );
    if (!action.again)
      return giveUp(`${action.label}: máy chủ dừng giữa chừng, không rõ đã làm xong chưa. Hãy kiểm tra rồi chạy tiếp`);
  }
  const { step_id: id } = await note(run, step, action.label, 'running');
  const close = (status, detail) =>
    pool.query('UPDATE flow_step SET status = $2, detail = $3, ended_at = now() WHERE step_id = $1', [
      id,
      status,
      detail?.slice(0, 8000) ?? null
    ]);
  try {
    const { api, user } = await asAdmin(run.run_as, `Workflow: ${run.flow_name}`);
    const out = await action.run(await fill(step.action, step.input, data), {
      ctx,
      api,
      user,
      event: `${run.event}`,
      id: `${run.uuid}_${step.id}`
    });
    await close(out.skipped ? 'skipped' : 'done', out.detail);
    if (step.name && out.output) run.vars[step.name] = out.output; // eslint-disable-line no-param-reassign
    return true;
  } catch (e) {
    const again = !(e instanceof Final) && !(e.status >= 400 && e.status < 500) && failed < TRIES;
    await close('failed', `${short(e)}${again ? '\nSẽ tự thử lại' : ''}`);
    if (!again) return giveUp(`${action.label}: ${short(e)}`);
    const after = 30 * 4 ** failed;
    await pool.query(
      `UPDATE flow_run SET status = 'queued', resume_at = now() + make_interval(secs => $2) WHERE run_id = $1`,
      [run.run_id, after]
    );
    return { after, tries: failed + 1 };
  }
}

/** ---------- Starting runs ---------- */
export const startRun = async (c, flow, event, ref) => {
  // Two workflows that keep setting each other off, or a stock that jumps up and down, stop here.
  const { n } = await one(
    c,
    `SELECT count(*)::int AS n FROM flow_run WHERE flow_id = $1 AND ref IS NOT DISTINCT FROM $2 AND created_at > now() - interval '1 hour'`,
    [flow.flow_id, ref]
  );
  const many = event !== 'schedule' && n >= SAME;
  if (many && n > SAME) return null;
  const facts = await load(flow.trigger, ref);
  return one(
    c,
    `INSERT INTO flow_run (flow_id, event, ref, subject, definition, status, error, finished_at, launched_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING run_id`,
    [
      flow.flow_id,
      event,
      ref,
      facts?.subject?.slice(0, 200) ?? null,
      JSON.stringify(flow.definition),
      many ? 'skipped' : 'queued',
      many ? `Đã chạy ${SAME} lần cho cùng một mục trong một giờ nên tạm bỏ qua` : null,
      many ? new Date() : null
    ]
  );
};
export async function takeEvents() {
  await pool.query(`DELETE FROM flow_event WHERE created_at < now() - interval '1 day'`);
  for (const e of await rows(pool, 'SELECT * FROM flow_event ORDER BY event_id LIMIT 200')) {
    await tx(async c => {
      if (!(await c.query('DELETE FROM flow_event WHERE event_id = $1', [e.event_id])).rowCount) return;
      for (const flow of await rows(c, 'SELECT * FROM flow WHERE active AND trigger = $1', [e.event]))
        await startRun(c, flow, e.event, e.ref);
    });
  }
}

/** ---------- pg-boss: the queue, retries, waits and clock, inside the store's own database ---------- */
async function step(b, job) {
  const later = await advance(job.data.run, { tries: job.data.tries, crashed: job.retryCount > 0 });
  if (later) await b.send(RUN, { run: job.data.run, tries: later.tries }, { startAfter: later.after });
}
async function ring(id) {
  const flow = await one(pool, `SELECT * FROM flow WHERE uuid = $1 AND active AND trigger = 'schedule'`, [id]);
  if (flow) await startRun(pool, flow, 'schedule', 0);
}

let boss;
/** Set by the Cloudflare Worker version. There nothing may keep running between two calls, so the queue is emptied once and closed. */
const once = () => globalThis.__evershopWorker;
async function open() {
  const b = new PgBoss({
    db: { executeSql: (sql, values) => pool.query(sql, values) },
    schema: 'flowq',
    application_name: 'workflow',
    ...(once() ? { supervise: false, schedule: false } : {})
  });
  b.on('error', logError);
  await b.start();
  await b.createQueue(RUN, {
    expireInSeconds: 600,
    retryLimit: TRIES,
    retryDelay: 30,
    retryBackoff: true,
    retentionSeconds: 100 * 86400,
    deleteAfterSeconds: 86400
  });
  await b.createQueue(CLOCK, { expireInSeconds: 60, retryLimit: 2, deleteAfterSeconds: 86400 });
  if (once()) return b;
  await b.work(RUN, { includeMetadata: true, localConcurrency: 4 }, ([job]) => step(b, job));
  await b.work(CLOCK, ([job]) => ring(job.data.flow));
  return b;
}
async function setClock(b) {
  const want = new Map(
    (await rows(pool, `SELECT uuid, definition FROM flow WHERE active AND trigger = 'schedule'`)).map(f => [
      f.uuid,
      cronOf(f.definition.schedule)
    ])
  );
  const have = new Map((await b.getSchedules(CLOCK)).map(s => [s.key, s.cron]));
  for (const [id, cron] of want)
    if (have.get(id) !== cron) await b.schedule(CLOCK, cron, { flow: id }, { tz: 'Asia/Ho_Chi_Minh', key: id });
  for (const id of have.keys()) if (!want.has(id)) await b.unschedule(CLOCK, id);
}
/** One pass on a Worker: what is due now, then close. Runs that wait stay in the queue for a later pass. */
async function pass() {
  const b = await open();
  try {
    await b.supervise();
    for (const f of await rows(
      pool,
      `SELECT uuid, definition FROM flow f WHERE active AND trigger = 'schedule' AND NOT EXISTS (SELECT 1 FROM flow_run r WHERE r.flow_id = f.flow_id AND r.event = 'schedule' AND r.created_at > now() - interval '55 seconds')`
    ))
      if (once().due(cronOf(f.definition.schedule), 'Asia/Ho_Chi_Minh')) await ring(f.uuid);
    await launch(b);
    for (let i = 0, jobs; i < 25 && (jobs = await b.fetch(RUN, { batchSize: 4, includeMetadata: true })).length; i++) {
      await Promise.all(
        jobs.map(async job => {
          try {
            await step(b, job);
            await b.complete(RUN, job.id);
          } catch (e) {
            logError(e);
            await b.fail(RUN, job.id, { message: short(e) });
          }
        })
      );
    }
  } finally {
    await b.stop({ graceful: false });
  }
}
/** Cron, every 10 seconds, in EverShop's job process. The first call starts the queue there, and it stays on. */
export async function tick() {
  if (once()) return pass();
  boss ??= open().catch(e => {
    boss = null;
    throw e;
  });
  const b = await boss;
  await setClock(b);
  return launch(b);
}
async function launch(b) {
  await takeEvents();
  for (const { run_id: run } of await rows(
    pool,
    `SELECT run_id FROM flow_run WHERE launched_at IS NULL AND status = 'queued' ORDER BY run_id LIMIT 500`
  )) {
    // Sent first, marked after: a crash between the two sends it twice, and the second job finds nothing to do.
    await b.send(RUN, { run });
    await pool.query('UPDATE flow_run SET launched_at = now() WHERE run_id = $1', [run]);
  }
  // Jobs that got lost, for example after restoring a backup, and runs whose job died every time.
  await pool.query(
    `UPDATE flow_run SET launched_at = NULL, status = 'queued', resume_at = NULL WHERE status IN ('waiting','queued') AND resume_at < now() - interval '1 hour'`
  );
  await pool.query(
    `UPDATE flow_run r SET status = 'failed', error = 'Máy chủ dừng giữa chừng nhiều lần', finished_at = now() WHERE status = 'running' AND launched_at < now() - interval '1 hour' AND NOT EXISTS (SELECT 1 FROM flow_step s WHERE s.run_id = r.run_id AND s.started_at > now() - interval '1 hour')`
  );
}
export const stopQueue = async () => {
  if (boss) await (await boss).stop({ graceful: false });
  boss = null;
};

/** ---------- Trying a workflow without doing anything ---------- */
export async function tryOut(definition, ref) {
  const ctx = await load(definition.trigger, ref);
  if (!ctx) return null;
  const vars = {};
  const out = [];
  for (let at = definition.steps[0]?.id ?? null; at;) {
    const { step, next } = find(definition.steps, at);
    const data = { ...ctx.data, steps: vars };
    at = next;
    if (step.type === 'stop') {
      out.push({ node: step.id, label: 'Dừng', status: 'done' });
      break;
    }
    if (step.type === 'wait') {
      out.push({ node: step.id, label: waitText(step), status: 'done', detail: 'Bỏ qua khi chạy thử' });
      continue;
    }
    if (step.type === 'if') {
      const d = decide(step, definition.trigger, data);
      at = (d.result ? step.yes : step.no)[0]?.id ?? next;
      out.push({
        node: step.id,
        label: d.result ? 'Điều kiện: đúng' : 'Điều kiện: sai',
        status: 'done',
        detail: d.detail
      });
      continue;
    }
    const { label } = ACTIONS[step.action];
    try {
      const r =
        step.action === 'notify'
          ? { detail: (await fill('notify', step.input, data)).text }
          : await ACTIONS[step.action].run(await fill(step.action, step.input, data), {
              ctx,
              dry: true,
              event: definition.trigger,
              id: 'test'
            });
      if (step.name && r.output) vars[step.name] = r.output;
      out.push({ node: step.id, label, status: r.skipped ? 'skipped' : 'done', detail: r.detail });
    } catch (e) {
      out.push({ node: step.id, label, status: 'failed', detail: short(e) });
      break;
    }
  }
  return { subject: ctx.subject, steps: out };
}
