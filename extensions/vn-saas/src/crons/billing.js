import { error } from '@evershop/evershop/lib/log';
import { reconcile } from '../services/pay/links.js';
import { advanceAll } from '../services/subscriptions.js';

export default async function billing() {
  // Look for money first, so a customer who has paid is not marked overdue.
  await reconcile(error);
  await advanceAll(new Date(), error);
}
