import { NavigationItem } from '@evershop/evershop/components/admin/NavigationItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const Box = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d="M3 6.5 10 3l7 3.5v7L10 17l-7-3.5zM3 6.5l7 3.5 7-3.5M10 10v7" />
  </svg>
);

/** In the Sale group, after Orders. */
export default function WarehouseMenu({ warehouse }) {
  return <NavigationItem Icon={Box} url={warehouse} title={_('Warehouse')} />;
}

export const layout = { areaId: 'omsMenuGroup', sortOrder: 12 };
export const query = `query Query { warehouse: url(routeId: "saasWarehouse") }`;
