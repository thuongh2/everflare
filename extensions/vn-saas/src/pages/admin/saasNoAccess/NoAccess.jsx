import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

export default function NoAccess() {
  return (
    <div className="mx-auto max-w-lg space-y-3 py-16">
      <h1 className="text-2xl font-semibold">{_('Your role does not include this page')}</h1>
      <p>
        {_(
          'Choose a page from the menu. If you need this one for your work, ask the owner of the store to change your role in Settings, Staff.'
        )}
      </p>
    </div>
  );
}
export const layout = { areaId: 'content', sortOrder: 10 };
