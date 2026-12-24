import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { date } from '../../../ui/kit.js';
import { PolicyText } from '../../../ui/legal.js';

export default function Policy({ policy: p, policies }) {
  if (!p) return null;
  return (
    <div className="page-width grid gap-10 py-10 md:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label={_('Policies')} className="flex flex-wrap content-start gap-x-5 gap-y-1 text-sm md:flex-col">
        {policies.map(o => (
          <a
            key={o.slug}
            href={`/chinh-sach/${o.slug}`}
            aria-current={o.slug === p.slug ? 'page' : undefined}
            className={`py-1 ${o.slug === p.slug ? 'font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
          >
            {o.title}
          </a>
        ))}
      </nav>
      <article className="max-w-prose">
        <h1 className="mb-2 text-3xl font-semibold">{p.title}</h1>
        <p className="mb-6 text-sm text-muted-foreground">
          {_('Version ${n}, published ${date}', { n: String(p.version), date: date(p.publishedAt) })}
        </p>
        <PolicyText body={p.body} />
      </article>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
export const query = `query Query { policy: vnPolicy(slug: getContextValue("vnSlug")) { slug title body version publishedAt } policies: vnPolicies { slug title } }`;
