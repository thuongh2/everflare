import { NavigationItem } from '@evershop/evershop/components/admin/NavigationItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const Speech = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 4h14v10H9l-4 3v-3H3zM6.5 7.5h7M6.5 10.5h4" />
  </svg>
);

/** In the Sale group, after Warehouse. */
export default function RequestMenu({ requests }) {
  return <NavigationItem Icon={Speech} url={requests} title={_('Customer requests')} />;
}

export const layout = { areaId: 'omsMenuGroup', sortOrder: 13 };
export const query = `query Query { requests: url(routeId: "saasRequests") }`;
