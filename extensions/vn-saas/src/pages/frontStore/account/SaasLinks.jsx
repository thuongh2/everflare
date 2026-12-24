import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

export default function SaasLinks() {
  return (
    <section className="flex flex-wrap gap-6 py-6 text-sm">
      <a className="underline" href="/account/organization">
        {_('Organization and plan')}
      </a>
      <a className="underline" href="/account/privacy">
        {_('Privacy')}
      </a>
      <a className="underline" href="/pricing">
        {_('Pricing')}
      </a>
    </section>
  );
}

export const layout = { areaId: 'accountPageContent', sortOrder: 5 };
