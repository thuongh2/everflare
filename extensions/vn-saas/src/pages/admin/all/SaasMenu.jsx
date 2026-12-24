import { NavigationItemGroup } from '@evershop/evershop/components/admin/NavigationItemGroup';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const icon = d => () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d={d} />
  </svg>
);
const Tag = icon('M3 3h7l7 7-7 7-7-7zM6.5 6.5h.01');
const People = icon(
  'M7 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 17c0-3 2-5 5-5s5 2 5 5M13 4a3 3 0 0 1 0 5M14 12c2.5.5 4 2.5 4 5'
);
const Shield = icon('M10 2l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V5z');

export default function SaasMenu({ plans, subscriptions, compliance }) {
  return (
    <NavigationItemGroup
      id="saasMenuGroup"
      name={_('SaaS')}
      items={[
        { Icon: Tag, url: plans, title: _('Plans') },
        { Icon: People, url: subscriptions, title: _('Subscriptions') },
        { Icon: Shield, url: compliance, title: _('Compliance') }
      ]}
    />
  );
}

export const layout = { areaId: 'adminMenu', sortOrder: 15 };

export const query = `
  query Query {
    plans: url(routeId: "saasPlans")
    subscriptions: url(routeId: "saasSubscriptions")
    compliance: url(routeId: "saasCompliance")
  }
`;
