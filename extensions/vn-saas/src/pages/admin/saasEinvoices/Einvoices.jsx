import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import {
  Action,
  AdminPage,
  api,
  date,
  Field,
  Form,
  List,
  money,
  Panel,
  Pick,
  Status,
  Text,
  useLoad
} from '../../../ui/kit.js';

const MOVING = ['pending', 'sending', 'issuing', 'processing'];
const REVIEW = ['draft', 'error', 'needs_review', 'skipped'];
export const vatChoices = () => [
  ['', _('Choose…')],
  ['10%', '10%'],
  ['8%', '8%'],
  ['5%', '5%'],
  ['0%', '0%'],
  ['KCT', _('Not subject to VAT')],
  ['KKKNT', _('Not declared')]
];

function Review({ id, close, changed }) {
  const loaded = useLoad(`/saas/admin/einvoices/${id}`);
  const [edit, setEdit] = React.useState(null);
  const [checked, setChecked] = React.useState(false);
  const box = React.useRef(null);
  React.useEffect(() => {
    if (loaded.data) setEdit({ buyer: loaded.data.buyer, lines: loaded.data.lines });
  }, [loaded.data]);
  React.useEffect(() => {
    if (edit) box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [Boolean(edit)]);
  const moving = loaded.data && MOVING.includes(loaded.data.status);
  React.useEffect(() => {
    if (!moving) return undefined;
    const t = setInterval(() => {
      loaded.reload();
      changed();
    }, 5000);
    return () => clearInterval(t);
  }, [moving]);
  if (loaded.error && !loaded.data)
    return (
      <Panel title={_('Invoice')}>
        <p role="alert" className="text-sm text-destructive">
          {loaded.error.message}
        </p>
      </Panel>
    );
  if (!edit)
    return (
      <Panel title={_('Invoice')}>
        <p className="text-sm">{_('Loading…')}</p>
      </Panel>
    );
  const d = loaded.data;
  const open = d.editable && !d.onXinvoice;
  const buyer = k => value => setEdit(e => ({ ...e, buyer: { ...e.buyer, [k]: value } }));
  const line = (i, k) => value =>
    setEdit(e => ({ ...e, lines: e.lines.map((l, n) => (n === i ? { ...l, [k]: value } : l)) }));
  const content = () => ({
    buyer: edit.buyer,
    lines: edit.lines.map(({ name, unit, vatRate }) => ({ name, unit, vatRate }))
  });
  const dirty =
    JSON.stringify(content()) !==
    JSON.stringify({ buyer: d.buyer, lines: d.lines.map(({ name, unit, vatRate }) => ({ name, unit, vatRate })) });
  const save = async () => {
    await api('PUT', `/saas/admin/einvoices/${id}`, content());
    await loaded.reload();
    await changed();
  };
  const missingVat = edit.lines.some(l => !l.vatRate);
  const cell = 'py-2 pr-3 align-top';
  return (
    <div ref={box} className="scroll-mt-20">
      <Panel
        title={d.kind === 'order' ? `${_('Order')} #${d.orderNumber}` : _('Subscription invoice')}
        actions={
          <div className="flex items-center gap-3">
            <Status value={d.status} />
            <Action run={close}>{_('Close')}</Action>
          </div>
        }
      >
        {d.lastError && (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {d.lastError}
          </p>
        )}
        {!d.paidOk && (
          <p role="alert" className="mb-4 text-sm text-destructive">
            {_('This order was refunded or canceled, so it cannot be issued here.')}
          </p>
        )}
        {d.invoiceNumber && (
          <p className="mb-4 text-sm">
            {_('Invoice number')}: <strong>{d.invoiceNumber}</strong> · {_('Tax authority code')}:{' '}
            <strong className="break-all">{d.taxAuthorityCode}</strong>
          </p>
        )}
        <Form submit={_('Save draft')} done={_('Draft saved')} onSubmit={save} hideSubmit={!open || !dirty}>
          <fieldset disabled={!open} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={_('Buyer name')}>
                <Text maxLength={100} value={edit.buyer.buyerName} onChange={buyer('buyerName')} />
              </Field>
              <Field label={_('Email that receives the invoice')}>
                <Text type="email" maxLength={50} value={edit.buyer.email} onChange={buyer('email')} />
              </Field>
              <Field label={_('Company name')} hint={_('Only when the customer asks for a company invoice')}>
                <Text maxLength={400} value={edit.buyer.companyName} onChange={buyer('companyName')} />
              </Field>
              <Field label={_('Tax code')}>
                <Text maxLength={14} value={edit.buyer.taxCode} onChange={buyer('taxCode')} />
              </Field>
              <div className="sm:col-span-2">
                <Field label={_('Address')}>
                  <Text maxLength={400} value={edit.buyer.address} onChange={buyer('address')} />
                </Field>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[46rem] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    {[
                      _('Product or service'),
                      _('Unit'),
                      _('Qty'),
                      _('Before VAT'),
                      _('VAT rate'),
                      _('VAT'),
                      _('Total')
                    ].map(h => (
                      <th key={h} className="whitespace-nowrap py-2 pr-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {edit.lines.map((l, i) => (
                    <tr key={i} className="border-b border-border">
                      <td className={`${cell} w-2/5`}>
                        <Text
                          aria-label={_('Product or service')}
                          required
                          maxLength={500}
                          value={l.name}
                          onChange={line(i, 'name')}
                        />
                      </td>
                      <td className={`${cell} w-20`}>
                        <Text
                          aria-label={_('Unit')}
                          required
                          maxLength={50}
                          value={l.unit}
                          onChange={line(i, 'unit')}
                        />
                      </td>
                      <td className={`${cell} pt-4`}>{l.quantity}</td>
                      <td className={`${cell} whitespace-nowrap pt-4`}>{money(d.lines[i].net)}</td>
                      <td className={`${cell} w-36`}>
                        {d.fixedVat ? (
                          <span className="inline-block pt-2">{l.vatRate}</span>
                        ) : (
                          <Pick
                            aria-label={_('VAT rate')}
                            value={l.vatRate}
                            onChange={line(i, 'vatRate')}
                            options={vatChoices().concat(
                              vatChoices().some(([v]) => v === l.vatRate) ? [] : [[l.vatRate, l.vatRate]]
                            )}
                          />
                        )}
                      </td>
                      <td className={`${cell} whitespace-nowrap pt-4`}>{money(d.lines[i].vat)}</td>
                      <td className={`${cell} whitespace-nowrap pt-4 font-medium`}>{money(d.lines[i].total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {dirty && (
              <p className="text-sm text-muted-foreground">{_('Save the draft to recalculate the amounts.')}</p>
            )}
            <dl className="ml-auto grid max-w-xs grid-cols-2 gap-1 text-sm">
              <dt>{_('Before VAT')}</dt>
              <dd className="text-right">{money(d.net)}</dd>
              <dt>{_('VAT')}</dt>
              <dd className="text-right">{money(d.vat)}</dd>
              <dt className="font-semibold">{_('Total')}</dt>
              <dd className="text-right font-semibold">{money(d.total)}</dd>
              <dt>{_('Customer paid')}</dt>
              <dd className="text-right">{money(d.paid)}</dd>
            </dl>
            {d.total !== d.paid && (
              <p role="alert" className="text-right text-sm text-destructive">
                {_('The invoice differs from the payment by')} {money(Math.abs(d.total - d.paid))}
              </p>
            )}
          </fieldset>
        </Form>
        {d.editable && d.paidOk && (
          <div className="mt-5 space-y-3 border-t border-border pt-4">
            <p className="text-sm">
              {_(
                'Issuing sends the invoice to the tax authority under your company name. It cannot be undone here; mistakes need a replacement or adjustment invoice on Xinvoice.'
              )}
            </p>
            {missingVat && <p className="text-sm text-destructive">{_('Choose a VAT rate for every line first.')}</p>}
            {d.status === 'needs_review' && (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={checked}
                  onChange={e => setChecked(e.target.checked)}
                />
                {_('I looked on Xinvoice and this invoice does not exist there.')}
              </label>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Action
                variant="default"
                size="default"
                disabled={dirty || missingVat || (d.status === 'needs_review' && !checked)}
                confirm={`${_('Issue this invoice for')} ${money(d.total)}?`}
                run={async () => {
                  try {
                    await api('POST', `/saas/admin/einvoices/${id}/issue`, { ...content(), notOnXinvoice: checked });
                  } finally {
                    await loaded.reload();
                    await changed();
                  }
                }}
              >
                {_('Issue invoice')}
              </Action>
              {['draft', 'error'].includes(d.status) && !d.onXinvoice && (
                <Action
                  variant="ghost"
                  size="default"
                  confirm={_('No invoice will be issued for this payment.')}
                  run={async () => {
                    await api('POST', `/saas/admin/einvoices/${id}/skip`);
                    await changed();
                    close();
                  }}
                >
                  {_('Do not issue')}
                </Action>
              )}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}

function Missing({ changed }) {
  const [number, setNumber] = React.useState('');
  return (
    <Panel
      title={_('Order not in the list?')}
      note={_('Orders paid before this feature was installed have no draft. Create one with the order number.')}
    >
      <Form
        className="flex flex-wrap items-end gap-3"
        submit={_('Create draft')}
        done={_('Draft created')}
        onSubmit={async () => {
          await api('POST', '/saas/admin/einvoices', { orderNumber: number });
          setNumber('');
          await changed();
        }}
      >
        <Field label={_('Order number')}>
          <Text required value={number} onChange={setNumber} placeholder="10001" />
        </Field>
      </Form>
    </Panel>
  );
}

export default function Einvoices() {
  const list = useLoad('/saas/admin/einvoices');
  const [filter, setFilter] = React.useState('review');
  const [selected, setSelected] = React.useState(null);
  const groups = {
    review: e => ['draft', 'error', 'needs_review'].includes(e.status),
    sent: e => ![...REVIEW].includes(e.status),
    all: () => true
  };
  const count = k => list.data?.filter(groups[k]).length ?? 0;
  const shown = { ...list, data: list.data?.filter(groups[filter]) ?? null };
  return (
    <AdminPage title={_('E-invoices')}>
      <Panel
        title={_('Invoices')}
        note={_('A draft appears here as soon as an order or a subscription is paid. Check it, then issue it.')}
        actions={<Action run={list.reload}>{_('Refresh')}</Action>}
      >
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label={_('Show')}>
          {[
            ['review', _('To review')],
            ['sent', _('Issued')],
            ['all', _('All')]
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={filter === k}
              onClick={() => setFilter(k)}
              className={`rounded-md border px-3 py-1.5 text-sm ${filter === k ? 'border-primary bg-primary text-primary-foreground' : 'border-border hover:bg-muted'}`}
            >
              {label} ({count(k)})
            </button>
          ))}
        </div>
        <List
          from={shown}
          empty={filter === 'review' ? _('Nothing waiting for review.') : _('No invoices yet.')}
          columns={[
            [_('Source'), e => (e.kind === 'order' ? `${_('Order')} #${e.orderNumber}` : _('Subscription'))],
            [_('Buyer'), e => e.buyer],
            [_('Total with VAT'), e => <span className="whitespace-nowrap">{money(e.total)}</span>],
            [_('Created'), e => <span className="whitespace-nowrap">{date(e.createdAt)}</span>],
            [_('Status'), e => <Status value={e.status} />],
            [_('Invoice number'), e => e.invoiceNumber],
            [
              '',
              e => <Action run={() => setSelected(e.id)}>{REVIEW.includes(e.status) ? _('Review') : _('View')}</Action>
            ]
          ]}
        />
      </Panel>
      {selected && <Review key={selected} id={selected} close={() => setSelected(null)} changed={list.reload} />}
      <Missing changed={list.reload} />
    </AdminPage>
  );
}

export const layout = { areaId: 'content', sortOrder: 10 };
