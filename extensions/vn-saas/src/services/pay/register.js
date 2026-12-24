import config from 'config';
import { error } from '@evershop/evershop/lib/log';
import { registerPaymentMethod } from '@evershop/evershop/checkout/services';
import { getConfig } from '@evershop/evershop/lib/util/getConfig';
import { hookAfter, hookBefore } from '@evershop/evershop/lib/util/hookable';
import { addPaymentTransaction, markOrderPlaced, updatePaymentStatus } from '@evershop/evershop/oms/services';
import { bankOn } from './orders.js';
import { LABELS, PROVIDERS, usable } from './providers.js';
import { refundHandler } from './refunds.js';

/**
 * EverShop cancels an order from what it read before, without a lock. The first step of canceling waits here for whoever
 * else is changing the order, and stops when it was paid, sent or canceled meanwhile. So stock comes back once.
 */
async function cancelOnce(orderId, connection) {
  const { rows } = await connection.query(
    'SELECT status, payment_status, shipment_status FROM "order" WHERE order_id = $1 FOR UPDATE',
    [orderId]
  );
  const now = rows[0];
  if (
    now?.status === 'canceled' ||
    now?.payment_status !== this.order.payment_status ||
    now?.shipment_status !== this.order.shipment_status
  )
    throw new Error('The order has changed. Open it again before canceling');
}

/** Tells EverShop about the payment methods: their order statuses, when checkout may offer them, and how to refund. */
export function registerPayments() {
  hookBefore('updatePaymentStatusToCancel', cancelOnce);
  const vi = getConfig('shop.language') === 'vi';
  const [paid, refunded, part, waiting] = vi
    ? ['Đã thanh toán', 'Đã hoàn tiền', 'Hoàn tiền một phần', 'Chờ xác nhận chuyển khoản']
    : ['Paid', 'Refunded', 'Partial refunded', 'Waiting for the transfer'];
  const codes = [...Object.keys(PROVIDERS), 'bank_transfer'];
  config.util.setModuleDefaults('oms', {
    order: {
      paymentStatus: {
        bank_transfer_pending: { name: waiting, badge: 'warning', isDefault: false, isCancelable: true },
        ...Object.fromEntries(
          codes.flatMap(c => [
            [
              `${c}_captured`,
              { name: paid, badge: 'success', isDefault: false, isCancelable: false, isRefundable: true }
            ],
            [
              `${c}_refunded`,
              { name: refunded, badge: 'destructive', isDefault: false, isCancelable: false, isRefundable: false }
            ],
            [
              `${c}_partial_refunded`,
              { name: part, badge: 'destructive', isDefault: false, isCancelable: false, isRefundable: true }
            ]
          ])
        )
      },
      psoMapping: {
        'bank_transfer_pending:*': 'new',
        ...Object.fromEntries(
          codes.flatMap(c => [
            [`${c}_captured:*`, 'processing'],
            [`${c}_captured:delivered`, 'completed'],
            [`${c}_refunded:*`, 'closed'],
            [`${c}_partial_refunded:*`, 'processing'],
            [`${c}_partial_refunded:delivered`, 'completed']
          ])
        )
      }
    }
  });
  const dong = () => getConfig('shop.currency') === 'VND';
  for (const p of Object.values(PROVIDERS)) {
    registerPaymentMethod({
      init: () => ({ code: p.code, name: LABELS[p.code] }),
      validator: ({ cartTotal } = {}) =>
        dong() && usable('Orders', cartTotal === undefined ? undefined : Math.round(cartTotal)).includes(p),
      refund: refundHandler,
      supportsPartialRefund: true
    });
  }
  registerPaymentMethod({
    init: () => ({ code: 'bank_transfer', name: LABELS.bank_transfer }),
    validator: () => dong() && bankOn(),
    refund: refundHandler,
    supportsPartialRefund: true
  });
  // A transfer is checked by a person, so the shop sees the order at once, as with cash on delivery.
  hookAfter('saveOrder', async (order, _cart, connection) => {
    if (order.payment_method !== 'bank_transfer') return;
    await addPaymentTransaction(
      connection,
      order.insertId,
      Number(order.grand_total),
      `transfer-${order.uuid}`,
      'offline',
      'authorize'
    );
    await updatePaymentStatus(order.insertId, 'bank_transfer_pending', connection);
  });
  hookAfter('createOrderFunc', async order => {
    if (order.payment_method === 'bank_transfer')
      try {
        await markOrderPlaced(order.insertId);
      } catch (e) {
        error(e);
      }
  });
}
