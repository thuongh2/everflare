import path from 'node:path';
import { registerJob } from '@evershop/evershop/lib/cronjob';
import { error } from '@evershop/evershop/lib/log';
import {
  CANONICAL_SHIPMENT_STATUSES,
  getShipmentStatusList,
  hookAfterChangePaymentStatus,
  registerShipmentStatus
} from '@evershop/evershop/oms/services';
import { getConfig } from '@evershop/evershop/lib/util/getConfig';
import { hookBefore } from '@evershop/evershop/lib/util/hookable';
import { addProcessor } from '@evershop/evershop/lib/util/registry';
import { registerMail } from './services/mail.js';
import { demoOn, registerDemo } from './services/demo.js';
import { because, PARCEL } from './services/warehouse.js';
import { registerPayments } from './services/pay/register.js';
import { draftForOrder, orderIsPaid } from './services/einvoice.js';

const SHIPPING = {
  pending: 'Chờ giao',
  partially_shipped: 'Giao một phần',
  shipped: 'Đang giao',
  partially_delivered: 'Nhận một phần',
  delivered: 'Đã giao',
  partially_canceled: 'Hủy một phần',
  canceled: 'Đã hủy'
};

export default function () {
  // EverShop keeps these labels in code, not in its translation files. Payment and order labels are in config/default.json.
  if (getConfig('shop.language') === 'vi') {
    addProcessor('rollupDisplay', display =>
      Object.fromEntries(Object.entries(display).map(([k, v]) => [k, { ...v, name: SHIPPING[k] ?? v.name }]))
    );
  }
  registerPayments();
  registerDemo();
  // EverShop only knows shipped, delivered and canceled; parcels here have more news than that.
  const vi = getConfig('shop.language') === 'vi';
  for (const [code, detail] of Object.entries(CANONICAL_SHIPMENT_STATUSES))
    if (['in_transit', 'out_for_delivery', 'attempt_fail', 'returned'].includes(code) && !getShipmentStatusList()[code])
      registerShipmentStatus(code, { ...detail, name: vi ? PARCEL[code] : detail.name });
  // Says why stock changes, for the stock log.
  hookBefore('saveOrder', async (_cart, connection) => {
    if (connection?.query) await because(connection, 'sale');
  });
  hookBefore('reStockAfterCancel', (orderId, connection) => because(connection, 'cancel'));
  registerMail();
  const job = (name, schedule, file) =>
    registerJob({ name, schedule, resolve: path.resolve(import.meta.dirname, 'crons', file), enabled: true });
  job('saasBilling', '*/5 * * * *', 'billing.js');
  job('vnPayments', '* * * * *', 'payments.js');
  job('saasEinvoice', '* * * * *', 'einvoice.js');
  job('vnNotify', '*/10 * * * * *', 'notify.js');
  job('vnWorkflow', '*/10 * * * * *', 'workflow.js');
  job('vnLegal', '7 * * * *', 'legal.js');
  if (demoOn) job('vnDemo', '*/15 * * * * *', 'demo.js');
  job('vnRetention', '17 2 * * *', 'retention.js');
  // Every payment method (COD, card, ...) reports a paid order through this one step.
  hookAfterChangePaymentStatus((result, orderId, status, connection) =>
    orderIsPaid(status) ? draftForOrder(connection, orderId, error) : undefined
  );
}
