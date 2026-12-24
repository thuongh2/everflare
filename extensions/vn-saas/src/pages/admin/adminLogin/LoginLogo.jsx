import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { Wordmark } from '../../../ui/brand.js';

/** Above the sign-in form. EverShop draws its own logo inside the form; admin.css hides that one. */
export default function LoginLogo() {
  return (
    <div className="login-logo">
      <Wordmark />
      <h1>{_('Sign in to the admin')}</h1>
    </div>
  );
}

export const layout = { areaId: 'content', sortOrder: 5 };
