import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Action, api, Area, date, Field, Panel, SettingPage, Text, useLoad } from '../../../ui/kit.js';
import { PolicyText } from '../../../ui/legal.js';
import { Part, useSettings } from '../../../ui/settings.js';

function Policy({ p, close, reload }) {
  const [v, setV] = React.useState({ title: p.title, body: p.body });
  const [view, setView] = React.useState(false);
  const gaps = [...v.body.matchAll(/\[(?:điền|chọn)[^\]]*\]/gi)].map(m => m[0]);
  const save = publish => async () => {
    await api('PUT', `/saas/admin/policies/${p.id}`, { ...v, publish });
    await reload();
    if (publish) close();
  };
  return (
    <div className="space-y-4 border-t border-border py-4">
      {view ? (
        <div className="rounded-md border border-border p-5">
          <h3 className="mb-3 text-xl font-semibold">{v.title}</h3>
          <PolicyText body={v.body} />
        </div>
      ) : (
        <>
          <Field label={_('Title')}>
            <Text value={v.title} maxLength="200" onChange={title => setV({ ...v, title })} />
          </Field>
          <Field label={_('Text')} hint={_('Start a line with ## for a heading and with - for a list.')}>
            <Area rows={18} value={v.body} onChange={body => setV({ ...v, body })} />
          </Field>
        </>
      )}
      {gaps.length > 0 && (
        <p className="text-sm">
          <strong>{_('Still to fill in:')}</strong> {gaps.join(' ')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Action
          variant="default"
          disabled={gaps.length > 0}
          confirm={_(
            'Customers will see this text. A published version cannot be changed, only replaced by a new one.'
          )}
          done={_('Published')}
          run={save(true)}
        >
          {_('Publish')}
        </Action>
        <Action done={_('Draft saved')} run={save(false)}>
          {_('Save draft')}
        </Action>
        <Action variant="ghost" run={async () => setView(!view)}>
          {view ? _('Edit') : _('Preview')}
        </Action>
        <Action
          variant="ghost"
          confirm={_('Replace your text with the sample made from the current settings?')}
          run={async () => {
            const s = await api('PUT', `/saas/admin/policies/${p.id}`, { reset: true });
            setV({ title: s.title, body: s.body });
            await reload();
          }}
        >
          {_('Use the sample text')}
        </Action>
        <Action variant="ghost" run={async () => close()}>
          {_('Close')}
        </Action>
      </div>
    </div>
  );
}

export default function Legal() {
  const { config, error, version, saved } = useSettings();
  const policies = useLoad('/saas/admin/policies');
  const [open, setOpen] = React.useState(null);
  if (!config)
    return (
      <SettingPage title={_('Legal')}>
        <p role="status" className="text-sm">
          {error ? error.message : _('Loading…')}
        </p>
      </SettingPage>
    );
  // New owner details also change the sample texts below.
  const p = {
    config,
    saved: data => {
      saved(data);
      policies.reload();
    }
  };
  const input = (v, on, k, label, more = {}) => (
    <Field label={label} hint={more.hint}>
      <Text maxLength="300" value={v[k]} onChange={on(k)} type={more.type ?? 'text'} />
    </Field>
  );
  return (
    <SettingPage title={_('Legal')}>
      <React.Fragment key={version}>
        <Part
          {...p}
          title={_('Who runs this store')}
          note={_('Shown at the bottom of every page, as the e-commerce law asks.')}
          names={[
            'legalName',
            'legalRep',
            'legalRegNo',
            'legalRegDate',
            'legalRegPlace',
            'legalTaxCode',
            'legalAddress',
            'legalPhone',
            'legalEmail',
            'moitUrl'
          ]}
        >
          {(v, on) => (
            <div className="grid gap-4 sm:grid-cols-2">
              {input(v, on, 'legalName', _('Company or household business name'))}
              {input(v, on, 'legalRep', _('Legal representative'))}
              {input(v, on, 'legalRegNo', _('Business registration number'))}
              {input(v, on, 'legalRegDate', _('Date of issue'), { hint: _('For example 15/03/2024') })}
              {input(v, on, 'legalRegPlace', _('Issued by'))}
              {input(v, on, 'legalTaxCode', _('Tax code'))}
              <div className="sm:col-span-2">{input(v, on, 'legalAddress', _('Registered address'))}</div>
              {input(v, on, 'legalPhone', _('Phone'))}
              {input(v, on, 'legalEmail', _('Email'), { type: 'email' })}
              <div className="sm:col-span-2">
                {input(v, on, 'moitUrl', _('Confirmation link from online.gov.vn'), {
                  hint: _('Paste it once your website notice is confirmed.')
                })}
              </div>
            </div>
          )}
        </Part>
        <Part
          {...p}
          title={_('Personal data')}
          note={_('Used in the privacy policy and the data processing record.')}
          names={['dpoName', 'dpoContact', 'dataPlace']}
        >
          {(v, on) => (
            <div className="grid gap-4 sm:grid-cols-2">
              {input(v, on, 'dpoName', _('Person in charge of data protection'))}
              {input(v, on, 'dpoContact', _('How to reach this person'))}
              <div className="sm:col-span-2">
                {input(v, on, 'dataPlace', _('Where the server and backups are'), {
                  hint: _('For example: data center in Hà Nội, provider name')
                })}
              </div>
            </div>
          )}
        </Part>
      </React.Fragment>
      <Panel
        title={_('Policies')}
        note={_(
          'These samples are a starting point, not legal advice. Read them, fill in what is missing and let a lawyer check them.'
        )}
      >
        {policies.error && (
          <p role="alert" className="text-sm text-destructive">
            {policies.error.message}
          </p>
        )}
        <ul className="divide-y divide-border">
          {policies.data?.map(x => (
            <li key={x.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium">{x.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {x.version
                      ? _('Version ${n}, published ${date}', { n: String(x.version), date: date(x.publishedAt) })
                      : _('Not published')}
                    {x.edited && `. ${_('Has an unpublished draft')}`}
                  </p>
                </div>
                <div className="flex gap-3 text-sm">
                  {x.version && (
                    <a className="py-1.5 underline" href={`/chinh-sach/${x.id}`} target="_blank" rel="noreferrer">
                      {_('View')}
                    </a>
                  )}
                  {open !== x.id && <Action run={async () => setOpen(x.id)}>{_('Edit')}</Action>}
                </div>
              </div>
              {open === x.id && (
                <div className="mt-3">
                  <Policy p={x} close={() => setOpen(null)} reload={policies.reload} />
                </div>
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </SettingPage>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
