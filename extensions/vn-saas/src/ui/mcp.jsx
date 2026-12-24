import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { builtInRoles } from './perms.js';

export const roleText = () => ({
  warehouse: builtInRoles().warehouse,
  viewer: [_('View only'), _('Sales, orders, products, codes and e-invoices. Changes nothing.')],
  support: [_('Customer support'), _('View, and hand orders to the carrier.')],
  accountant: [_('Accountant'), _('View, and ask to record payments, refund and issue e-invoices.')],
  owner: [_('Everything'), _('Also change prices, stock and discount codes, and ask to cancel orders.')]
});

export function RolePicker({ roles, value, onChange, name }) {
  const known = roleText(),
    same = [_('The same as my role'), _('Never more than you may do yourself.')];
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-medium">{_('What the AI may do')}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {roles.map(r => (
          <label
            key={r}
            className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 ${value === r ? 'border-primary' : 'border-border'}`}
          >
            <input
              type="radio"
              className="mt-1"
              name={name}
              value={r}
              checked={value === r}
              onChange={() => onChange(r)}
            />
            <span>
              <span className="block text-sm font-semibold">{(known[r] ?? same)[0]}</span>
              <span className="block text-sm text-muted-foreground">{(known[r] ?? same)[1]}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
