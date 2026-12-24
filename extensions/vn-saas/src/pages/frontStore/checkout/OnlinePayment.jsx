import { Button } from '@evershop/evershop/components/common/ui/Button';
import { toast } from '@evershop/evershop/components/common/ui/Sonner';
import { useCheckout, useCheckoutDispatch } from '@evershop/evershop/components/frontStore/checkout/CheckoutContext';
import { _ } from '@evershop/evershop/lib/locale/translate/_';
import React from 'react';
import { api } from '../../../ui/kit.js';

const text = () => ({
  payos: _('You see a QR code to scan with any banking app. The order is confirmed by itself when the money arrives.'),
  vnpay: _('You continue on the VNPay page: bank app QR, ATM card or international card.'),
  momo: _('You continue on the MoMo page and confirm in the MoMo app.'),
  zalopay: _('You continue on the ZaloPay page and confirm in the ZaloPay app.'),
  demo: _('You continue on a practice page and choose whether the payment works. No real money moves.'),
  bank_transfer: _(
    'You see our account number after ordering. We confirm the order when we have received the transfer.'
  )
});

function PlaceOrder({ code }) {
  const { checkout } = useCheckoutDispatch();
  const { loadingStates, orderPlaced } = useCheckout();
  return (
    <Button
      type="button"
      size="xl"
      className="w-full"
      disabled={loadingStates.placingOrder || orderPlaced}
      onClick={async e => {
        e.preventDefault();
        try {
          await checkout();
        } catch (err) {
          toast.error(err.message || _('Failed to place order. Please try again.'));
        }
      }}
    >
      {orderPlaced
        ? _('Opening the payment page…')
        : loadingStates.placingOrder
          ? _('Placing Order...')
          : code === 'bank_transfer'
            ? _('Place Order')
            : _('Order and pay')}
    </Button>
  );
}

/** Adds the Vietnamese payment methods to checkout. EverShop decides which ones this cart may use. */
export default function OnlinePayment() {
  const { orderPlaced, orderId, checkoutData } = useCheckout();
  const { registerPaymentComponent } = useCheckoutDispatch();
  const method = checkoutData.paymentMethod;
  React.useEffect(() => {
    for (const [code, note] of Object.entries(text())) {
      registerPaymentComponent(code, {
        formRenderer: () => <p className="py-2 text-sm text-muted-foreground">{note}</p>,
        checkoutButtonRenderer: () => <PlaceOrder code={code} />
      });
    }
  }, [registerPaymentComponent]);
  React.useEffect(() => {
    if (!orderPlaced || !orderId || !text()[method]) return;
    const page = `/payment/${orderId}`;
    // The order exists now. If the gateway cannot be reached, its payment page offers another way.
    if (method === 'bank_transfer') window.location.href = page;
    else
      api('POST', `/saas/pay/orders/${orderId}`, { method }).then(
        out => {
          window.location.href = out.url ?? page;
        },
        () => {
          window.location.href = `${page}?failed=${method}`;
        }
      );
  }, [orderPlaced, orderId]);
  return null;
}
export const layout = { areaId: 'checkoutFormAfter', sortOrder: 5 };
