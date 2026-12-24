import { NavigationItem } from '@evershop/evershop/components/admin/NavigationItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const Paper = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d="M5 2h7l4 4v12H5zM8 9h5M8 13h5" />
  </svg>
);

/** In the Sale group, right under Orders. */
export default function EinvoiceMenu({ einvoices }) {
  return <NavigationItem Icon={Paper} url={einvoices} title={_('E-invoices')} />;
}

export const layout = { areaId: 'omsMenuGroup', sortOrder: 20 };
export const query = `query Query { einvoices: url(routeId: "saasEinvoices") }`;
