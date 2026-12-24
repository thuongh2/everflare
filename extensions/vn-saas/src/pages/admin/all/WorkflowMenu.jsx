import { NavigationItem } from '@evershop/evershop/components/admin/NavigationItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const Branch = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d="M7 2h6v4H7zM2 14h6v4H2zM12 14h6v4h-6zM10 6v4M5 14v-4h10v4" />
  </svg>
);

/** In the Sale group, after E-invoices. */
export default function WorkflowMenu({ workflows }) {
  return <NavigationItem Icon={Branch} url={workflows} title={_('Workflows')} />;
}

export const layout = { areaId: 'omsMenuGroup', sortOrder: 25 };
export const query = `query Query { workflows: url(routeId: "saasWorkflows") }`;
