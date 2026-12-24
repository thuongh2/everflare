import { fail, one, pool, rows, text, tx, uuid } from '../../lib/core.js';
import { ask } from '../ai/chat.js';
import { aiReady } from '../ai/model.js';
import { mailReady } from '../mail.js';
import { ACTIONS, actionsFor } from './actions.js';
import { fieldsOf, kindOf, OPS, sampleOf, TRIGGERS } from './catalog.js';
import { clean, named } from './definition.js';
import { startRun, tryOut } from './engine.js';
import { TEMPLATES } from './templates.js';

const load = id => one(pool, 'SELECT * FROM flow WHERE uuid = $1', [uuid(id)]).then(f => f ?? fail(404, 'NOT_FOUND'));
/** Everything the editor needs to draw its choices. */
export const catalog = async () => ({
  triggers: Object.entries(TRIGGERS).map(([key, t]) => ({
    key,
    label: t.label,
    fields: fieldsOf(key),
    actions: actionsFor(kindOf(key))
  })),
  ops: OPS,
  templates: TEMPLATES,
  ai: aiReady(),
  mail: mailReady(),
  secret: (await one(pool, 'SELECT secret FROM flow_secret LIMIT 1')).secret
});
export const listFlows = () =>
  rows(
    pool,
    `SELECT f.uuid AS id, f.name, f.active, f.trigger, a.email AS "by", (a.admin_user_id IS NULL OR NOT a.status) AS orphan,
  (SELECT count(*)::int FROM flow_run r WHERE r.flow_id = f.flow_id AND r.created_at > now() - interval '30 days') AS runs, (SELECT count(*)::int FROM flow_run r WHERE r.flow_id = f.flow_id AND r.status = 'waiting') AS waiting,
  (SELECT count(*)::int FROM flow_run r WHERE r.flow_id = f.flow_id AND r.status = 'failed' AND r.created_at > now() - interval '30 days') AS failed, (SELECT max(created_at) FROM flow_run r WHERE r.flow_id = f.flow_id) AS last
  FROM flow f LEFT JOIN admin_user a ON a.admin_user_id = f.run_as ORDER BY f.active DESC, f.flow_id DESC`
  ).then(l => l.map(f => ({ ...f, triggerLabel: TRIGGERS[f.trigger]?.label })));
export async function getFlow(id) {
  const f = await load(id);
  const runs = await rows(
    pool,
    `SELECT uuid AS id, subject, status, error, created_at AS at, resume_at AS "resumeAt", finished_at AS "finishedAt" FROM flow_run WHERE flow_id = $1 ORDER BY run_id DESC LIMIT 50`,
    [f.flow_id]
  );
  return { id: f.uuid, name: f.name, active: f.active, definition: f.definition, runs };
}
export async function saveFlow(id, body) {
  const name = named(body.name);
  const d = clean(body.definition);
  const f = id
    ? ((await one(
        pool,
        'UPDATE flow SET name = $2, trigger = $3, definition = $4, updated_at = now() WHERE uuid = $1 RETURNING uuid',
        [uuid(id), name, d.trigger, JSON.stringify(d)]
      )) ?? fail(404, 'NOT_FOUND'))
    : await one(pool, 'INSERT INTO flow (name, trigger, definition) VALUES ($1,$2,$3) RETURNING uuid', [
        name,
        d.trigger,
        JSON.stringify(d)
      ]);
  return getFlow(f.uuid);
}
/** Whoever switches it on is the person its actions run as. Switching it off also ends the runs that are waiting. */
export async function switchFlow(id, active, user) {
  const f = await load(id);
  if (active === true && !clean(f.definition).steps.length)
    fail(400, 'FLOW_INVALID', 'Thêm ít nhất một bước trước khi bật');
  await tx(async c => {
    await c.query('UPDATE flow SET active = $2, run_as = CASE WHEN $2 THEN $3 ELSE run_as END WHERE flow_id = $1', [
      f.flow_id,
      active === true,
      user.admin_user_id
    ]);
    if (active !== true)
      await c.query(
        `UPDATE flow_run SET status = 'stopped', error = 'Luồng đã tắt', finished_at = now(), resume_at = NULL WHERE flow_id = $1 AND status IN ('queued','waiting')`,
        [f.flow_id]
      );
  });
  return getFlow(id);
}
export async function removeFlow(id) {
  const f = await load(id);
  if (f.active) fail(409, 'FLOW_ON', 'Tắt luồng trước khi xóa');
  await pool.query('DELETE FROM flow WHERE flow_id = $1', [f.flow_id]);
}
export async function getRun(id) {
  const r =
    (await one(
      pool,
      `SELECT r.*, f.name, f.uuid AS flow FROM flow_run r JOIN flow f USING (flow_id) WHERE r.uuid = $1`,
      [uuid(id)]
    )) ?? fail(404, 'NOT_FOUND');
  return {
    id: r.uuid,
    flow: r.flow,
    name: r.name,
    subject: r.subject,
    status: r.status,
    error: r.error,
    at: r.created_at,
    resumeAt: r.resume_at,
    steps: await rows(
      pool,
      `SELECT step_id::float8 AS id, node, label, status, detail, started_at AS at FROM flow_step WHERE run_id = $1 ORDER BY step_id`,
      [r.run_id]
    )
  };
}
/** `go`: a failed run starts again at the step that failed. `stop`: a waiting run ends. */
export async function answerRun(id, what) {
  const r =
    what === 'go'
      ? await one(
          pool,
          `UPDATE flow_run r SET status = 'queued', error = NULL, finished_at = NULL, launched_at = NULL FROM flow f WHERE f.flow_id = r.flow_id AND f.active AND r.uuid = $1 AND r.status = 'failed' RETURNING 1 AS ok`,
          [uuid(id)]
        )
      : await one(
          pool,
          `UPDATE flow_run SET status = 'stopped', error = 'Nhân viên dừng', finished_at = now(), resume_at = NULL WHERE uuid = $1 AND status IN ('queued','waiting') RETURNING 1 AS ok`,
          [uuid(id)]
        );
  if (!r) fail(409, 'RUN_CHANGED', 'Lượt chạy này đã đổi trạng thái, hoặc luồng đang tắt. Hãy tải lại trang');
  return getRun(id);
}
/** Runs a schedule now, for real. */
export async function runNow(id) {
  const f = await load(id);
  if (!f.active) fail(409, 'FLOW_OFF', 'Bật luồng trước');
  if (f.trigger !== 'schedule') fail(400, 'INVALID_INPUT');
  await startRun(pool, f, 'schedule', 0);
  return getFlow(id);
}
/** Shows what would happen with the newest matching order, customer... without doing it. */
export async function testFlow(body) {
  const d = clean(body.definition);
  const ref = await sampleOf(d.trigger);
  return (
    (ref === null ? null : await tryOut(d, ref)) ??
    fail(409, 'NO_SAMPLE', 'Chưa có dữ liệu nào để chạy thử với sự kiện này')
  );
}

const GUIDE =
  () => `Bạn soạn workflow tự động cho cửa hàng. Chỉ trả về MỘT đối tượng JSON, không giải thích, không khối mã.
Dạng: {"name": "tên ngắn", "definition": {"trigger": "...", "schedule": {"every":"day|week|month","time":"08:00","day":1}, "steps": [...]}}. "schedule" chỉ có khi trigger là "schedule" (day: thứ 0-6 với 0 là Chủ nhật, hoặc ngày 1-28).
Bước: {"type":"if","match":"all|any","rules":[{"field":"...","op":"...","value":...}],"yes":[bước],"no":[bước]} | {"type":"wait","amount":3,"unit":"minute|hour|day"} | {"type":"do","action":"...","name":"tên_bước (chỉ cần khi bước sau dùng kết quả)","input":{...}} | {"type":"stop"}.
Chèn dữ liệu vào chữ bằng {{ tên.trường }}, tiền bằng {{ order.total | money }}, kết quả bước trước bằng {{ steps.tên_bước.code }}.
So sánh: ${JSON.stringify(OPS)}. value của number là số, yesno là true/false, choice là một mã trong options.
Sự kiện và trường: ${JSON.stringify(Object.fromEntries(Object.keys(TRIGGERS).map(k => [k, { label: TRIGGERS[k].label, fields: Object.fromEntries(fieldsOf(k).map(f => [f.key, f.options ? { [f.type]: Object.keys(f.options) } : f.type])) }])))}
Việc: ${JSON.stringify(Object.fromEntries(Object.entries(ACTIONS).map(([k, a]) => [k, { label: a.label, only: a.kinds, input: Object.fromEntries(a.fields.map(f => [f.key, { type: f.type, required: f.required, options: f.options && Object.keys(f.options), min: f.min, max: f.max }])) }])))}
Không có việc nào để thu tiền, hoàn tiền hay xuất hóa đơn. Sau bước chờ, luôn kiểm tra lại điều kiện trước khi làm. Viết nội dung bằng tiếng Việt.`;
/** Turns a sentence into a workflow. It is only a draft: it opens in the editor, switched off and not saved. */
export async function draftFlow(body) {
  const wish = text(body.text, 'text', 2000);
  let prompt = wish;
  for (let i = 0; ; i += 1) {
    const said = await ask(GUIDE(), prompt);
    try {
      const out = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1));
      return { name: String(out.name || 'Workflow mới').slice(0, 150), definition: clean(out.definition) };
    } catch (e) {
      if (i)
        fail(
          422,
          'AI_DRAFT_FAILED',
          `AI chưa soạn được luồng hợp lệ (${String(e.message).slice(0, 200)}). Hãy mô tả rõ hơn`
        );
      prompt = `${wish}\n\nLần trước bạn trả về:\n${said.slice(0, 6000)}\n\nLỗi: ${e.message}\nHãy sửa và trả về JSON đầy đủ.`;
    }
  }
}
/** Cron: step details hold customer data, so finished runs go after 90 days. */
export const forgetOldRuns = () => pool.query(`DELETE FROM flow_run WHERE finished_at < now() - interval '90 days'`);
