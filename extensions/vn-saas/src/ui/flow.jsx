import { Button } from '@evershop/evershop/components/common/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@evershop/evershop/components/common/ui/DropdownMenu';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Area, Field, Num, Pick, Text } from './kit.js';

let count = 0;
const newId = () => {
  count += 1;
  return `n${Date.now().toString(36)}${count}`;
};
export const withIds = steps =>
  steps.map(s => ({
    ...s,
    id: s.id ?? newId(),
    ...(s.type === 'if' ? { yes: withIds(s.yes ?? []), no: withIds(s.no ?? []) } : {})
  }));
const units = () => ({ minute: _('minutes'), hour: _('hours'), day: _('days') });
/** Names of earlier results a text may use, such as steps.coupon.code. */
const results = steps =>
  steps.flatMap(s => [
    ...(s.type === 'do' && s.name
      ? ({ coupon: ['code', 'ends'], ai: ['text'], webhook: ['status', 'body'] }[s.action]?.map(k => [
          `steps.${s.name}.${k}`,
          `${s.name}: ${{ code: _('the code'), ends: _('its last day'), text: _('the text'), status: _('answer code'), body: _('answer') }[k]}`
        ]) ?? [])
      : []),
    ...(s.type === 'if' ? [...results(s.yes), ...results(s.no)] : [])
  ]);

/** A text field with a list of facts that go in where the cursor is. */
function Words({ f, value, onChange, c }) {
  const box = React.useRef(null);
  const put = key => {
    if (!key) return;
    const field = c.trigger.fields.find(x => x.key === key);
    const word = `{{ ${key}${field?.type === 'number' && /total|spent|price|amount/.test(key) ? ' | money' : ''} }}`;
    const el = box.current?.querySelector('input,textarea');
    const at = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? at;
    onChange(value.slice(0, at) + word + value.slice(end));
  };
  const Box = f.type === 'long' ? Area : Text;
  return (
    <div ref={box} className="space-y-1">
      <Field label={f.label}>
        <Box value={value} maxLength={f.max} onChange={onChange} />
      </Field>
      <Pick
        aria-label={`${_('Insert a fact')}: ${f.label}`}
        value=""
        onChange={put}
        options={[['', _('Insert a fact…')], ...results(c.all), ...c.trigger.fields.map(x => [x.key, x.label])]}
      />
    </div>
  );
}
function Inputs({ step, change, c }) {
  const action = c.trigger.actions.find(a => a.key === step.action);
  const v = step.input ?? {};
  const on = key => x => {
    const input = { ...v, [key]: x };
    if (x === '') delete input[key];
    change({ input });
  };
  return (
    <div className="space-y-4">
      {action.note && <p className="text-sm text-muted-foreground">{action.note}</p>}
      {action.fields
        .filter(f => !f.when || v[f.when[0]] === f.when[1])
        .map(f =>
          f.type === 'yesno' ? (
            <label key={f.key} className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={v[f.key] === true}
                onChange={e => on(f.key)(e.target.checked)}
              />
              {f.label}
            </label>
          ) : f.type === 'choice' ? (
            <Field key={f.key} label={f.label}>
              <Pick
                value={v[f.key] ?? ''}
                onChange={on(f.key)}
                options={[...(v[f.key] ? [] : [['', _('Choose…')]]), ...Object.entries(f.options)]}
              />
            </Field>
          ) : f.type === 'number' ? (
            <div key={f.key} className="max-w-60">
              <Field label={f.label}>
                <Num min={f.min} max={f.max} value={v[f.key]} onChange={on(f.key)} />
              </Field>
            </div>
          ) : f.pattern ? (
            <div key={f.key} className="max-w-60">
              <Field label={f.label}>
                <Text value={v[f.key]} maxLength={f.max} onChange={on(f.key)} />
              </Field>
            </div>
          ) : (
            <Words key={f.key} f={f} value={v[f.key] ?? ''} onChange={on(f.key)} c={c} />
          )
        )}
      {['coupon', 'ai', 'webhook'].includes(step.action) && (
        <div className="max-w-60">
          <Field label={_('Name of this step')} hint={_('Lets later steps use its result.')}>
            <Text
              value={step.name}
              maxLength={30}
              onChange={name => change({ name: name || undefined })}
              placeholder={step.action}
            />
          </Field>
        </div>
      )}
    </div>
  );
}
const first = f => (f.type === 'yesno' ? true : f.type === 'choice' ? Object.keys(f.options)[0] : '');
function Rules({ step, change, c }) {
  const set = (i, r) => change({ rules: step.rules.map((x, n) => (n === i ? r : x)) });
  const make = key => {
    const f = c.trigger.fields.find(x => x.key === key);
    return { field: key, op: Object.keys(c.ops[f.type])[0], value: first(f) };
  };
  return (
    <div className="space-y-3">
      {step.rules.length > 1 && (
        <Field label={_('Counts as true when')}>
          <Pick
            value={step.match}
            onChange={match => change({ match })}
            options={[
              ['all', _('all of these are true')],
              ['any', _('any of these is true')]
            ]}
          />
        </Field>
      )}
      {step.rules.map((r, i) => {
        const f = c.trigger.fields.find(x => x.key === r.field);
        if (!f) return null;
        return (
          <div key={i} className="flow-rule">
            <Pick
              aria-label={_('Fact')}
              value={r.field}
              onChange={key => set(i, make(key))}
              options={c.trigger.fields.map(x => [x.key, x.label])}
            />
            <Pick
              aria-label={_('Comparison')}
              value={r.op}
              onChange={op => set(i, { ...r, op })}
              options={Object.entries(c.ops[f.type])}
            />
            {['empty', 'filled'].includes(r.op) ? (
              <span />
            ) : f.type === 'number' ? (
              <Num aria-label={_('Value')} value={r.value} onChange={value => set(i, { ...r, value })} />
            ) : f.type === 'choice' ? (
              <Pick
                aria-label={_('Value')}
                value={r.value}
                onChange={value => set(i, { ...r, value })}
                options={Object.entries(f.options)}
              />
            ) : f.type === 'yesno' ? (
              <Pick
                aria-label={_('Value')}
                value={r.value ? 'y' : 'n'}
                onChange={x => set(i, { ...r, value: x === 'y' })}
                options={[
                  ['y', _('yes')],
                  ['n', _('no')]
                ]}
              />
            ) : (
              <Text
                aria-label={_('Value')}
                value={r.value}
                maxLength={200}
                onChange={value => set(i, { ...r, value })}
              />
            )}
            {step.rules.length > 1 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => change({ rules: step.rules.filter((x, n) => n !== i) })}
              >
                {_('Remove')}
              </Button>
            )}
          </div>
        );
      })}
      {step.rules.length < 10 && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => change({ rules: [...step.rules, make(c.trigger.fields[0].key)] })}
        >
          {_('Add a condition')}
        </Button>
      )}
    </div>
  );
}
/** One line that says what a closed step does. */
function brief(s, c) {
  if (s.type === 'stop') return _('Stops here');
  if (s.type === 'wait') return `${s.amount || '?'} ${units()[s.unit]}`;
  if (s.type === 'if')
    return s.rules
      .map(r => {
        const f = c.trigger.fields.find(x => x.key === r.field);
        if (!f) return '?';
        const v =
          f.type === 'choice'
            ? f.options[r.value]
            : f.type === 'yesno'
              ? r.value
                ? _('yes')
                : _('no')
              : f.type === 'number'
                ? Number(r.value || 0).toLocaleString('vi-VN')
                : r.value;
        const op = c.ops[f.type][r.op] ?? '';
        return op.includes('…')
          ? `${f.label} ${op.replace('…', v)}`
          : `${f.label} ${op}${['empty', 'filled'].includes(r.op) ? '' : ` ${v}`}`;
      })
      .join(s.match === 'any' ? _(' or ') : _(' and '));
  const v = s.input ?? {};
  return v.subject ?? v.text ?? v.url ?? v.reason ?? v.prompt ?? v.prefix ?? _('Not filled in yet');
}
function Step({ step, change, remove, up, down, c }) {
  const [open, setOpen] = React.useState(step.fresh === true);
  const action = step.type === 'do' && c.trigger.actions.find(a => a.key === step.action);
  const title =
    step.type === 'if'
      ? _('Condition')
      : step.type === 'wait'
        ? _('Wait')
        : step.type === 'stop'
          ? _('Stop')
          : (action?.label ?? step.action);
  return (
    <>
      <section className={`flow-card is-${step.type}`} aria-label={title}>
        <button
          type="button"
          className="flow-head"
          aria-expanded={open}
          disabled={step.type === 'stop'}
          onClick={() => setOpen(!open)}
        >
          <strong>{title}</strong>
          <span>{brief(step, c)}</span>
        </button>
        {open && step.type !== 'stop' && (
          <div className="mt-3">
            {step.type === 'if' ? (
              <Rules step={step} change={change} c={c} />
            ) : step.type === 'wait' ? (
              <div className="grid max-w-sm grid-cols-2 gap-3">
                <Field label={_('How long')}>
                  <Num min="1" value={step.amount} onChange={amount => change({ amount })} />
                </Field>
                <Field label={_('Unit')}>
                  <Pick value={step.unit} onChange={unit => change({ unit })} options={Object.entries(units())} />
                </Field>
              </div>
            ) : action ? (
              <Inputs step={step} change={change} c={c} />
            ) : null}
          </div>
        )}
        <div className="flow-tools">
          {up && (
            <Button type="button" size="sm" variant="ghost" onClick={up}>
              {_('Move up')}
            </Button>
          )}
          {down && (
            <Button type="button" size="sm" variant="ghost" onClick={down}>
              {_('Move down')}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              const inside = step.type === 'if' && step.yes.length + step.no.length;
              if (!inside || window.confirm(_('Remove this condition and the steps inside it?'))) remove();
            }}
          >
            {_('Remove')}
          </Button>
        </div>
      </section>
      {step.type === 'if' && (
        <div className={`flow-split ${step.no.length ? '' : 'no-else'} ${step.yes.length ? '' : 'no-then'}`}>
          {[
            ['yes', _('If true')],
            ['no', _('If false')]
          ].map(([key, label]) => (
            <div key={key} className="flow-branch" role="group" aria-label={label}>
              <p className="flow-label">{label}</p>
              <StepList steps={step[key]} onChange={list => change({ [key]: list })} c={c} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}
function Add({ c, add, label, small }) {
  const make = key => {
    const base = { id: newId(), fresh: true };
    if (key === 'if') {
      const f = c.trigger.fields[0];
      add({
        ...base,
        type: 'if',
        match: 'all',
        rules: [{ field: f.key, op: Object.keys(c.ops[f.type])[0], value: first(f) }],
        yes: [],
        no: []
      });
    } else if (key === 'wait') add({ ...base, type: 'wait', amount: 1, unit: 'day' });
    else if (key === 'stop') add({ ...base, type: 'stop' });
    else {
      const a = c.trigger.actions.find(x => x.key === key);
      add({
        ...base,
        type: 'do',
        action: key,
        input: Object.fromEntries(
          a.fields.filter(f => f.type === 'choice').map(f => [f.key, Object.keys(f.options)[0]])
        )
      });
    }
  };
  const item = 'cursor-pointer data-highlighted:bg-accent data-highlighted:text-accent-foreground';
  return (
    <div className={`flow-add ${small ? 'is-small' : ''}`}>
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={label} title={label}>
          {small ? '+' : `+ ${_('Add a step')}`}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="center"
          className="max-h-[min(20rem,var(--available-height))] w-auto min-w-48 overflow-y-auto"
        >
          <DropdownMenuLabel>{_('Do')}</DropdownMenuLabel>
          {c.trigger.actions.map(a => (
            <DropdownMenuItem key={a.key} className={item} onClick={() => make(a.key)}>
              {a.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{_('Control')}</DropdownMenuLabel>
          {[
            ['if', _('Condition')],
            ['wait', _('Wait')],
            ['stop', _('Stop')]
          ].map(([key, text]) => (
            <DropdownMenuItem key={key} className={item} onClick={() => make(key)}>
              {text}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
export function StepList({ steps, onChange, c }) {
  const swap = (i, j) => {
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const put = i => s => onChange([...steps.slice(0, i), s, ...steps.slice(i)]);
  return (
    <>
      <Add
        c={c}
        small={steps.length > 0}
        add={put(0)}
        label={steps.length ? _('Add a step before the first one') : _('Add a step')}
      />
      {steps.map((s, i) => (
        <React.Fragment key={s.id}>
          <Step
            step={s}
            c={c}
            change={part => {
              const next = { ...s, ...part };
              delete next.fresh;
              onChange(steps.map((x, n) => (n === i ? next : x)));
            }}
            remove={() => onChange(steps.filter((x, n) => n !== i))}
            up={i > 0 && (() => swap(i, i - 1))}
            down={i < steps.length - 1 && (() => swap(i, i + 1))}
          />
          {s.type !== 'stop' && (
            <Add
              c={c}
              small={i < steps.length - 1}
              add={put(i + 1)}
              label={_('Add a step after step ${n}', { n: i + 1 })}
            />
          )}
        </React.Fragment>
      ))}
    </>
  );
}
