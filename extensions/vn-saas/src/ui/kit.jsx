import { SettingMenu } from '@evershop/evershop/components/admin/SettingMenu';
import { Badge } from '@evershop/evershop/components/common/ui/Badge';
import { Button } from '@evershop/evershop/components/common/ui/Button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@evershop/evershop/components/common/ui/Select';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/** Messages for errors people can act on. Anything else shows the server's own text. */
const messages = () => ({
  LOGIN_REQUIRED: _('Please log in again.'),
  Unauthorized: _('Your account may not do this. Ask an owner.'),
  ROLE_NOT_ALLOWED: _('Your role in this organization may not do this.'),
  SEAT_LIMIT_REACHED: _('This plan has no free seat. Upgrade the plan or remove a member.'),
  STAFF_EXISTS: _('Somebody with this email is already on the staff.'),
  STAFF_LOCKED: _('Unlock the account first.'),
  NOT_YOURSELF: _('You cannot lock your own account.'),
  ROLE_IN_USE: _('Somebody still has this role. Give them another one first.'),
  ROLE_NAME_USED: _('Another role already has this name.'),
  LINK_ENDED: _('This link has expired or was already used. Ask the owner for a new one.'),
  WEAK_PASSWORD: _('The password must have 12 to 72 characters.'),
  LAST_OWNER: _('There must be at least one owner.'),
  PAY_FIRST: _('Pay the open invoice before changing plan.'),
  NEXT_PERIOD_PAID: _('The next period is already paid. Contact us to change this.'),
  CANCELLATION_PENDING: _('Resume the subscription first.'),
  ALREADY_SUBSCRIBED: _('This organization already has a subscription.'),
  OUTSTANDING_INVOICE: _('Pay the open invoice first.'),
  INVITE_NOT_FOUND: _('This invitation has expired or was already used.'),
  INVITE_FOR_ANOTHER_EMAIL: _('This invitation is for another email address. Log in with that address.'),
  ALREADY_REQUESTED: _('You already asked for deletion.'),
  VAT_REQUIRED: _('Choose a VAT rate for every line first.'),
  COMPANY_REQUIRED: _('A tax code needs a company name.'),
  BUYER_REQUIRED: _('Enter a buyer or company name.'),
  EINVOICE_LOCKED: _('This invoice was already sent or changed. Refresh the page.'),
  EINVOICE_EXISTS: _('This order already has an invoice in the list.'),
  ORDER_NOT_FOUND: _('No order has this number.'),
  ORDER_NOT_PAID: _('This order is not paid, or was refunded.'),
  ORDER_NOT_VND: _('Only orders in VND can be invoiced.'),
  XINVOICE_NOT_CONFIGURED: _('Set up Xinvoice first, in Settings, E-invoices.'),
  PAY_NOT_CONFIGURED: _('This payment gateway is not set up yet.'),
  PAY_METHOD_OFF: _('This payment method is not available for this amount. Choose another one.'),
  ORDER_NOT_WAITING: _('This order is not waiting for money. Refresh the page.'),
  REFERENCE_USED: _('This transaction code was already recorded.'),
  NOTE_REQUIRED: _('Say why the amount differs from the total'),
  MAIL_NOT_CONFIGURED: _('Set up the email server first.'),
  MCP_OFF: _('AI connections are switched off.'),
  ROLE_TOO_HIGH: _('You cannot give more rights than you have.'),
  NOT_ALLOWED: _('Your account may not do this. Ask an owner.'),
  APPROVAL_CHANGED: _('The store changed since this was asked. Read the new text and answer again.'),
  AI_ALREADY_ANSWERED: _('This was already answered.'),
  CONNECT_EXPIRED: _('This request has expired. Start again from the AI app.'),
  BOT_NOT_CONFIGURED: _('Enter the bot token and save it first.'),
  NO_RECIPIENT: _('Choose who receives the messages first.'),
  BAD_CHAT_ID: _('This chat id is not valid.'),
  NOT_FAILED: _('This message was already sent again. Refresh the list.'),
  STEP_CHANGED: _('This order already moved on. Refresh the page.'),
  ORDER_NOT_PAID_YET: _('The money for this order has not arrived yet.'),
  TERMS_NEEDED: _('Please agree to the terms of sale first.'),
  POLICY_HAS_GAPS: _('Fill in every place marked [điền …] or [chọn …] before publishing.'),
  BAD_MOIT_URL: _('The link must be on online.gov.vn or dichvucong.gov.vn.'),
  BAD_TAX_CODE: _('A tax code has 10, 12 or 13 digits.'),
  WHY_NEEDED: _('Write why this does not apply to you.'),
  BAD_FOUND_AT: _('Enter when the incident was found. It cannot be in the future.'),
  CANNOT_EXTEND: _('This deadline cannot be moved again.'),
  REQUEST_NOT_FOUND: _('No request matches this code and email.'),
  TOO_MANY_REQUESTS: _('You sent several requests in the last hour. Try again later.'),
  PAY_UNAVAILABLE: _('The payment gateway did not answer. Try again in a moment, or choose another method.')
});

export async function api(method, path, body) {
  let response;
  let out;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {})
    });
    out = await response.json();
  } catch {
    throw new Error(_('Could not reach the store. Check your connection.'));
  }
  if (response.ok) return out.data;
  const e = out.error ?? {};
  throw Object.assign(new Error(messages()[e.code ?? e.message] ?? e.message ?? _('Something went wrong')), {
    code: e.code
  });
}

/** Load a list; `reload` refreshes it without hiding what is on screen, also when it fails: then `error` comes with the old data. */
export function useLoad(path) {
  const [state, set] = React.useState({ data: null, error: null });
  const latest = React.useRef(path);
  latest.current = path;
  const reload = React.useCallback(async () => {
    if (!path) return;
    try {
      const data = await api('GET', path);
      if (latest.current === path) set({ data, error: null });
    } catch (error) {
      if (latest.current === path) set(s => ({ data: s.data, error }));
    }
  }, [path]);
  React.useEffect(() => {
    set({ data: null, error: null });
    reload();
  }, [reload]);
  return { ...state, reload };
}

/** A button that runs once at a time, reports the result, and can ask first. */
export function Action({ run, done, confirm, children, ...props }) {
  const [busy, setBusy] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await run();
      if (done) toast.success(done);
    } catch (e) {
      toast.error(e.message);
    }
    setBusy(false);
    setAsking(false);
  };
  if (asking) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2" role="alert">
        <span className="text-sm">{confirm}</span>
        <Button type="button" variant="destructive" size="sm" isLoading={busy} onClick={go}>
          {children}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setAsking(false)}>
          {_('Keep')}
        </Button>
      </span>
    );
  }
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      isLoading={busy}
      onClick={() => (confirm ? setAsking(true) : go())}
      {...props}
    >
      {children}
    </Button>
  );
}

export function Form({ onSubmit, done, submit, hideSubmit, children, className = 'space-y-4' }) {
  const [busy, setBusy] = React.useState(false);
  return (
    <form
      className={className}
      onSubmit={async event => {
        event.preventDefault();
        setBusy(true);
        try {
          await onSubmit();
          if (done) toast.success(done);
        } catch (e) {
          toast.error(e.message);
        }
        setBusy(false);
      }}
    >
      {children}
      {!hideSubmit && (
        <Button type="submit" isLoading={busy}>
          {submit}
        </Button>
      )}
    </form>
  );
}

export const box =
  'h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-60';
export function Field({ label, hint, children }) {
  return (
    <label className="block space-y-1">
      <span className="block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}
export const Text = ({ value, onChange, ...props }) => (
  <input className={box} value={value ?? ''} onChange={e => onChange(e.target.value)} {...props} />
);
export const Area = ({ value, onChange, ...props }) => (
  <textarea
    className={`${box} h-auto py-2`}
    rows={4}
    value={value ?? ''}
    onChange={e => onChange(e.target.value)}
    {...props}
  />
);
export function Pick({ value, onChange, options, required, disabled, name, ...props }) {
  const now = String(value ?? '');
  return (
    <Select
      items={options.map(([v, label]) => ({ value: String(v), label }))}
      value={now}
      onValueChange={next => {
        if (next !== null && next !== now) onChange(next);
      }}
      required={required}
      disabled={disabled}
      name={name}
    >
      <SelectTrigger {...props} className={`${box} cursor-pointer gap-2 text-left`}>
        <SelectValue className="block min-w-0 truncate" />
      </SelectTrigger>
      <SelectContent
        align="start"
        alignItemWithTrigger={false}
        className="max-h-[min(20rem,var(--available-height))] w-auto min-w-(--anchor-width) max-w-[min(28rem,var(--available-width))] p-1"
      >
        {options.map(([v, label]) => (
          <SelectItem
            key={v}
            value={String(v)}
            className="cursor-pointer data-highlighted:bg-accent data-highlighted:text-accent-foreground [&>div]:min-w-0 [&>div]:shrink [&>div]:whitespace-normal"
          >
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
/** Whole numbers only. '' while the field is empty; the server checks the range again. */
export const Num = ({ value, onChange, ...props }) => (
  <input
    className={box}
    type="number"
    step="1"
    min="0"
    value={value ?? ''}
    onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))}
    {...props}
  />
);

export const money = n => `${Number(n).toLocaleString('vi-VN')} ₫`;
export const date = (d, time) =>
  d
    ? new Date(d).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        ...(time ? { hour: '2-digit', minute: '2-digit' } : {})
      })
    : '';

const looks = {
  working: 'success',
  invited: 'warning',
  locked: 'destructive',
  active: 'success',
  done: 'success',
  waiting: 'warning',
  sent: 'success',
  queued: 'warning',
  sending: 'warning',
  draft: 'warning',
  paid: 'success',
  valid: 'success',
  completed: 'success',
  trialing: 'warning',
  past_due: 'destructive',
  open: 'warning',
  incomplete: 'warning',
  pending: 'warning',
  retained: 'warning',
  error: 'destructive',
  needs_review: 'destructive',
  check: 'destructive',
  later: 'warning',
  todo: 'warning',
  invalid: 'destructive',
  failed: 'destructive'
};
const statusText = s =>
  ({
    working: _('Working normally'),
    invited: _('Has not chosen a password'),
    locked: _('Locked'),
    todo: _('To do'),
    na: _('Does not apply'),
    waiting: _('Needs your approval'),
    done: _('Done'),
    running: _('Working'),
    declined: _('Refused'),
    expired: _('Expired'),
    paused: _('Off'),
    active: _('Active'),
    trialing: _('Trial'),
    past_due: _('Overdue'),
    incomplete: _('Waiting for first payment'),
    canceled: _('Ended'),
    check: _('To check'),
    later: _('Waiting'),
    jumped: _('Skipped'),
    halted: _('Stopped'),
    resolved: _('Settled'),
    hidden: _('Hidden'),
    open: _('Unpaid'),
    paid: _('Paid'),
    void: _('Void'),
    pending: _('Waiting'),
    sending: _('Sending'),
    queued: _('Waiting'),
    sent: _('Sent'),
    draft: _('Draft'),
    skipped: _('Not issued'),
    issuing: _('Issuing'),
    processing: _('At the tax authority'),
    valid: _('Accepted'),
    invalid: _('Rejected'),
    failed: _('Failed'),
    error: _('Needs correction'),
    needs_review: _('Check on Xinvoice'),
    withdrawn: _('Withdrawn'),
    retained: _('Orders kept until retention ends'),
    completed: _('Completed')
  })[s] ?? s;
export const Status = ({ value }) => <Badge variant={looks[value] ?? 'secondary'}>{statusText(value)}</Badge>;

export function Panel({ title, note, actions, children }) {
  return (
    <section className="rounded-lg border border-border bg-card p-5 text-card-foreground">
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{title}</h2>
            {note && <p className="mt-1 max-w-prose text-sm text-muted-foreground">{note}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
/** `columns`: [heading, row => cell]. */
export function List({ from, columns, empty, rowKey = r => r.id }) {
  const problem = from.error && (
    <p role="alert" className="text-sm text-destructive">
      {from.error.message}
    </p>
  );
  if (!from.data) return problem || <p className="text-sm text-muted-foreground">{_('Loading…')}</p>;
  if (!from.data.length) return problem || <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      {problem}
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            {columns.map(([h], i) => (
              <th key={i} className="whitespace-nowrap py-2 pr-4 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {from.data.map(r => (
            <tr key={rowKey(r)} className="border-b border-border align-top last:border-0">
              {columns.map(([, cell], i) => (
                <td key={i} className="py-3 pr-4">
                  {cell(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export const AdminPage = ({ title, children }) => (
  <div className="mx-auto w-full max-w-6xl space-y-5 px-4 pb-10">
    <h1 className="text-xl font-semibold">{title}</h1>
    {children}
  </div>
);

/** A page inside Settings: EverShop's own settings menu on the left, this page on the right. */
export const SettingPage = ({ title, children }) => (
  <div className="main-content-inner">
    <div className="setting-page grid grid-cols-6 gap-x-5">
      <div className="col-span-2">
        <SettingMenu />
      </div>
      <div className="col-span-4 space-y-5 pb-10">
        <h1 className="text-xl font-semibold">{title}</h1>
        {children}
      </div>
    </div>
  </div>
);

export function StorePage({ active, title, children }) {
  const tab = (id, href, label) => (
    <a
      href={href}
      aria-current={active === id ? 'page' : undefined}
      className={`-mb-px border-b-2 py-3 text-sm ${active === id ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
    >
      {label}
    </a>
  );
  return (
    <div className="mx-auto max-w-4xl space-y-6 py-10">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <nav className="flex gap-6 overflow-x-auto border-b border-border">
        {tab('account', '/account', _('My account'))}
        {tab('organization', '/account/organization', _('Organization'))}
        {tab('privacy', '/account/privacy', _('Privacy'))}
      </nav>
      {children}
    </div>
  );
}
