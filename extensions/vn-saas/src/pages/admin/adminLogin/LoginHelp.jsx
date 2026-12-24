import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';

export default function LoginHelp() {
  return <p className="login-help">{_('Forgot your password? Ask the owner of the store for a link to reset it.')}</p>;
}

export const layout = { areaId: 'content', sortOrder: 15 };
