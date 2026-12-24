import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/** The owner of the store and the published policies, on every page. */
export default function LegalFooter({ owner: o, policies }) {
  if (!o.name && !policies.length) return null;
  const reg = [
    o.regNo && `${_('Business registration')} ${o.regNo}`,
    o.regDate && `${_('issued')} ${o.regDate}`,
    o.regPlace
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <div className="vn-legal page-width mb-6 space-y-4 text-sm">
      {policies.length > 0 && (
        <nav aria-label={_('Policies')} className="flex flex-wrap gap-x-5 gap-y-2">
          {policies.map(p => (
            <a key={p.slug} className="hover:underline" href={`/chinh-sach/${p.slug}`}>
              {p.title}
            </a>
          ))}
          <a className="hover:underline" href="/yeu-cau">
            {_('Send a request or complaint')}
          </a>
        </nav>
      )}
      {o.name && (
        <address className="space-y-1 not-italic">
          <p className="font-medium">{o.name}</p>
          {o.rep && (
            <p>
              {_('Representative')}: {o.rep}
            </p>
          )}
          {(reg || o.tax) && <p>{[reg, o.tax && `${_('Tax code')} ${o.tax}`].filter(Boolean).join('. ')}</p>}
          {o.address && <p>{o.address}</p>}
          {(o.phone || o.email) && (
            <p>
              {o.phone && <a href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>{o.phone}</a>}
              {o.phone && o.email && ', '}
              {o.email && <a href={`mailto:${o.email}`}>{o.email}</a>}
            </p>
          )}
          {o.moitUrl && (
            <p>
              <a className="underline" href={o.moitUrl} rel="noreferrer">
                {_('Registered with the e-commerce authority')}
              </a>
            </p>
          )}
        </address>
      )}
    </div>
  );
}
export const layout = { areaId: 'footerBottom', sortOrder: 5 };
export const query = `query Query { owner: vnShopOwner { name rep regNo regDate regPlace tax address phone email moitUrl } policies: vnPolicies { slug title } }`;
