import { PageHeading } from '@evershop/evershop/components/admin/PageHeading';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

export default function OrderEditPageHeading({ backUrl, order }) {
  return <PageHeading backUrl={backUrl} heading={`${_('Order')} #${order.orderNumber}`} />;
}
export const layout = { areaId: 'content', sortOrder: 5 };
export const query = `
  query Query {
    order(uuid: getContextValue("orderId", null)) { orderNumber }
    backUrl: url(routeId: "orderGrid")
  }
`;
