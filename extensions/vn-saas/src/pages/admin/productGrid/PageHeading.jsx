import { PageHeading } from '@evershop/evershop/components/admin/PageHeading';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

/** EverShop titles this list "Create a new product". */
export default function ProductGridPageHeading() {
  return <PageHeading heading={_('Products')} />;
}
export const layout = { areaId: 'content', sortOrder: 10 };
