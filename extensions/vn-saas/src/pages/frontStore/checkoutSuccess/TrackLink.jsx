import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

export default function TrackLink({ order }) {
  return order ? (
    <p className="my-6">
      <a
        className="inline-flex h-11 items-center rounded-md border border-foreground px-4 font-medium"
        href={`/don-hang/${order.uuid}`}
      >
        {_('Follow your order')}
      </a>
    </p>
  ) : null;
}
export const layout = { areaId: 'checkoutSuccessPageLeft', sortOrder: 100 };
export const query = `query Query { order(uuid: getContextValue("orderId")) { uuid } }`;
