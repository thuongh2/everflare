import { useCartState } from '@evershop/evershop/components/frontStore/cart/CartContext';
import { useCheckout } from '@evershop/evershop/components/frontStore/checkout/CheckoutContext';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api } from '../../../ui/kit.js';
import { AdsText, AgreeText, Tick } from '../../../ui/legal.js';

/** Above the order button. A tick is stored right away with the version of the terms, and the server refuses an order without it. */
export default function Terms({ version }) {
  const {
    data: { uuid }
  } = useCartState();
  const { form } = useCheckout();
  const [failed, setFailed] = React.useState('');
  const save = purpose => async e => {
    const box = e.target;
    setFailed('');
    try {
      await api('POST', '/privacy/checkout', { cartId: uuid, purpose, granted: box.checked });
    } catch (x) {
      form.setValue(purpose === 'terms' ? 'vnTerms' : 'vnMarketing', false);
      setFailed(x.message);
    }
  };
  if (!version) return null; // nothing to agree to yet
  return (
    <div className="mt-6">
      <Tick
        id="vnTerms"
        error={form.formState.errors.vnTerms?.message}
        {...form.register('vnTerms', {
          required: _('Please agree to the terms of sale first.'),
          onChange: save('terms')
        })}
      >
        <AgreeText />
      </Tick>
      <Tick id="vnMarketing" {...form.register('vnMarketing', { onChange: save('marketing') })}>
        <AdsText />
      </Tick>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {failed}
        </p>
      )}
    </div>
  );
}
export const layout = { areaId: 'checkoutButtonBefore', sortOrder: 10 };
export const query = `query Query { version: vnTermsVersion }`;
