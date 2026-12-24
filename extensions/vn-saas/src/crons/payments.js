import { error } from '@evershop/evershop/lib/log';
import { reconcile } from '../services/pay/links.js';
import { cancelUnpaid } from '../services/pay/orders.js';
import { reconcileRefunds } from '../services/pay/refunds.js';

export default async function payments() {
  await reconcile(error);
  await reconcileRefunds(error);
  // Last, so an order that was paid a moment ago is not given back to stock.
  await cancelUnpaid(error);
}
