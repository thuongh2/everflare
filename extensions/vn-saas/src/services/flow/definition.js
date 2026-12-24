import jsonLogic from 'json-logic-js';
import { fail, text } from '../../lib/core.js';
import { ACTIONS, liquid } from './actions.js';
import { fieldsOf, kindOf, OPS, TRIGGERS } from './catalog.js';

/**
 * { trigger, schedule?, steps: [
 *   { id, type: 'if', match: 'all' | 'any', rules: [{ field, op, value }], yes: [...], no: [...] },
 *   { id, type: 'wait', amount, unit: 'minute' | 'hour' | 'day' }, { id, type: 'do', action, name?, input }, { id, type: 'stop' } ] }
 */
const UNITS = { minute: 60, hour: 3600, day: 86400 };
const UNIT_NAMES = { minute: 'phút', hour: 'giờ', day: 'ngày' };
const bad = (step, why) => fail(400, 'FLOW_INVALID', step ? `${step}: ${why}` : why);
const EVERY = ['day', 'week', 'month'];

function cleanSchedule(s) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s?.time ?? '');
  if (!m || !EVERY.includes(s.every)) bad(null, 'Chọn giờ chạy và chu kỳ');
  const day = s.every === 'day' ? null : Number(s.day);
  if (s.every === 'week' && !(day >= 0 && day <= 6)) bad(null, 'Chọn thứ trong tuần');
  if (s.every === 'month' && !(day >= 1 && day <= 28)) bad(null, 'Chọn ngày trong tháng, từ 1 đến 28');
  return { every: s.every, time: s.time, ...(day === null ? {} : { day }) };
}
export const cronOf = s => {
  const [h, m] = s.time.split(':').map(Number);
  return `${m} ${h} ${s.every === 'month' ? s.day : '*'} * ${s.every === 'week' ? s.day : '*'}`;
};

function template(value, where) {
  try {
    liquid.parse(value);
  } catch (e) {
    bad(where, `chỗ {{ }} chưa đúng (${String(e.message).split('\n')[0].slice(0, 120)})`);
  }
  return value;
}
function cleanInput(action, input, where) {
  const out = {};
  for (const f of action.fields) {
    const v = input?.[f.key];
    const empty = v === undefined || v === null || v === '';
    if (f.type === 'yesno') {
      out[f.key] = v === true;
      continue;
    }
    if (empty) {
      if (f.required) bad(where, `chưa điền "${f.label}"`);
      continue;
    }
    if (f.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < f.min || v > f.max)
        bad(where, `"${f.label}" phải từ ${f.min.toLocaleString('vi-VN')} đến ${f.max.toLocaleString('vi-VN')}`);
      out[f.key] = v;
      continue;
    }
    if (f.type === 'choice') {
      out[f.key] = Object.hasOwn(f.options, v) ? v : bad(where, `"${f.label}" không hợp lệ`);
      continue;
    }
    if (typeof v !== 'string' || v.length > f.max) bad(where, `"${f.label}" dài quá ${f.max} ký tự`);
    if (f.pattern && !new RegExp(f.pattern).test(v)) bad(where, `"${f.label}" chỉ gồm chữ không dấu và số`);
    out[f.key] = template(v, where);
  }
  return out;
}
/** Checks everything a browser or an AI may send, and keeps only what is known. */
export function clean(definition) {
  const d = definition && typeof definition === 'object' ? definition : {};
  const trigger = Object.hasOwn(TRIGGERS, d.trigger ?? '') ? d.trigger : bad(null, 'Chọn sự kiện bắt đầu');
  const fields = Object.fromEntries(fieldsOf(trigger).map(f => [f.key, f]));
  const kind = kindOf(trigger);
  const ids = new Set();
  const names = new Set();
  let count = 0;
  const list = (steps, depth) => {
    if (!Array.isArray(steps)) bad(null, 'Danh sách bước không hợp lệ');
    if (depth > 5) bad(null, 'Tối đa 5 tầng điều kiện');
    return steps.map(s => {
      count += 1;
      if (count > 50) bad(null, 'Tối đa 50 bước');
      const where = `Bước ${count}`;
      const id =
        /^[a-z0-9]{1,20}$/.test(s?.id ?? '') && !ids.has(s.id)
          ? s.id
          : `s${count}${Math.random().toString(36).slice(2, 8)}`;
      ids.add(id);
      if (s?.type === 'stop') return { id, type: 'stop' };
      if (s?.type === 'wait')
        return Object.hasOwn(UNITS, s.unit ?? '') &&
          Number.isInteger(s.amount) &&
          s.amount > 0 &&
          s.amount * UNITS[s.unit] <= 90 * 86400
          ? { id, type: 'wait', amount: s.amount, unit: s.unit }
          : bad(where, 'thời gian chờ từ 1 phút đến 90 ngày');
      if (s?.type === 'if') {
        if (!Array.isArray(s.rules) || !s.rules.length || s.rules.length > 10) bad(where, 'cần từ 1 đến 10 điều kiện');
        const rules = s.rules.map(r => {
          const f = Object.hasOwn(fields, r?.field ?? '') ? fields[r.field] : bad(where, 'chọn thông tin để so sánh');
          const op = Object.hasOwn(OPS[f.type], r.op ?? '') ? r.op : bad(where, `chọn cách so sánh "${f.label}"`);
          if (['empty', 'filled'].includes(op)) return { field: f.key, op };
          const v = r.value;
          const ok =
            f.type === 'number'
              ? typeof v === 'number' && Number.isFinite(v)
              : f.type === 'yesno'
                ? typeof v === 'boolean'
                : f.type === 'choice'
                  ? Object.hasOwn(f.options, v ?? '')
                  : typeof v === 'string' && v.trim() && v.length <= 200;
          return ok ? { field: f.key, op, value: v } : bad(where, `điền giá trị cho "${f.label}"`);
        });
        return {
          id,
          type: 'if',
          match: s.match === 'any' ? 'any' : 'all',
          rules,
          yes: list(s.yes ?? [], depth + 1),
          no: list(s.no ?? [], depth + 1)
        };
      }
      if (s?.type !== 'do' || !Object.hasOwn(ACTIONS, s.action ?? '')) bad(where, 'chọn việc cần làm');
      const action = ACTIONS[s.action];
      if (action.kinds && !action.kinds.includes(kind)) bad(where, `"${action.label}" không dùng được với sự kiện này`);
      const name = s.name
        ? /^[a-z][a-z0-9_]{0,29}$/.test(s.name)
          ? s.name
          : bad(where, 'tên bước chỉ gồm chữ thường không dấu, số và _')
        : undefined;
      if (name && names.has(name)) bad(where, `tên "${name}" đã dùng ở bước khác`);
      names.add(name);
      return { id, type: 'do', action: s.action, ...(name ? { name } : {}), input: cleanInput(action, s.input, where) };
    });
  };
  return {
    trigger,
    ...(trigger === 'schedule' ? { schedule: cleanSchedule(d.schedule) } : {}),
    steps: list(d.steps ?? [], 1)
  };
}
export const named = v => text(v, 'name', 150);

/** ---------- Walking through the steps ---------- */
/** The step with this id, and the id of what comes after it once its branches are done. */
export function find(steps, id, after = null) {
  for (let i = 0; i < steps.length; i += 1) {
    const s = steps[i];
    const next = steps[i + 1]?.id ?? after;
    if (s.id === id) return { step: s, next };
    if (s.type === 'if') {
      const got = find(s.yes, id, next) ?? find(s.no, id, next);
      if (got) return got;
    }
  }
  return null;
}
export const secondsOf = s => s.amount * UNITS[s.unit];
export const waitText = s => `Chờ ${s.amount} ${UNIT_NAMES[s.unit]}`;

const low = v =>
  String(v ?? '')
    .toLowerCase()
    .trim();
jsonLogic.add_operation('low', low);
function logic({ field, op, value }, type) {
  const v = { var: field };
  if (type !== 'text') return { [{ gte: '>=', gt: '>', lte: '<=', lt: '<', eq: '===', ne: '!==' }[op]]: [v, value] };
  if (op === 'empty' || op === 'filled') return { [op === 'empty' ? '===' : '!==']: [{ low: v }, ''] };
  if (op === 'has' || op === 'hasnt')
    return op === 'has' ? { in: [low(value), { low: v }] } : { '!': { in: [low(value), { low: v }] } };
  return { [op === 'eq' ? '===' : '!==']: [{ low: v }, low(value)] };
}
export function decide(step, trigger, data) {
  const fields = Object.fromEntries(fieldsOf(trigger).map(f => [f.key, f]));
  const parts = step.rules.map(r => ({
    ok: jsonLogic.apply(logic(r, fields[r.field].type), data),
    r,
    f: fields[r.field]
  }));
  const show = (f, v) =>
    f.type === 'choice'
      ? (f.options[v] ?? v)
      : f.type === 'yesno'
        ? v
          ? 'có'
          : 'không'
        : f.type === 'number'
          ? Number(v).toLocaleString('vi-VN')
          : v;
  const detail = parts
    .map(
      ({ ok, r, f }) =>
        `${ok ? 'Đúng' : 'Sai'}: ${f.label} ${OPS[f.type][r.op]}${r.value === undefined ? '' : ` ${show(f, r.value)}`} (hiện là ${show(f, jsonLogic.apply({ var: r.field }, data)) || 'trống'})`
    )
    .join('\n');
  return { result: step.match === 'any' ? parts.some(p => p.ok) : parts.every(p => p.ok), detail };
}
/** Fills the {{ }} in an action's fields. */
export async function fill(action, input, data) {
  const out = {};
  for (const f of ACTIONS[action].fields)
    out[f.key] =
      typeof input[f.key] === 'string' && f.type !== 'choice'
        ? (await liquid.parseAndRender(input[f.key], data)).slice(0, 10000)
        : input[f.key];
  return out;
}
