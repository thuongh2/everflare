import { NavigationItem } from '@evershop/evershop/components/admin/NavigationItem';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

const Coin = () => (
  <svg
    viewBox="0 0 20 20"
    width="16"
    height="16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d="M2 5h16v10H2zM2 8.5h16M5 12.5h3" />
  </svg>
);

/** In the Sale group, right under Orders. */
export default function PaymentMenu({ payments }) {
  return <NavigationItem Icon={Coin} url={payments} title={_('Payments')} />;
}

export const layout = { areaId: 'omsMenuGroup', sortOrder: 15 };
export const query = `query Query { payments: url(routeId: "saasPayments") }`;
