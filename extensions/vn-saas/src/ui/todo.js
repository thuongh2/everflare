import { _ } from '@evershop/evershop/lib/locale/translate/_';

/** Work that is waiting, from /saas/admin/today: [count, label, page]. Used by the dashboard and the bell. */
export const todoItems = t =>
  [
    [t.approvals, _('requests from an outside AI to approve'), '/admin/setting/mcp'],
    [t.ship, _('orders to ship'), '/admin/orders?shipment_status=pending'],
    [
      t.collect,
      _('delivered COD orders not yet marked as paid'),
      '/admin/orders?payment_status=cod_pending&shipment_status=delivered'
    ],
    [t.einvoices, _('e-invoices to review and issue'), '/admin/saas/einvoices'],
    [t.transfers, _('bank transfers to confirm'), '/admin/orders?payment_status=bank_transfer_pending'],
    [t.payments, _('payments that need a look'), '/admin/saas/payments'],
    [t.refunds, _('refunds stuck for over a day'), '/admin/saas/payments'],
    [t.requests, _('customer requests and complaints to answer'), '/admin/saas/requests'],
    [t.deletions, _('requests to delete personal data'), '/admin/saas/requests#delete'],
    [t.messages, _('unread customer messages'), '/admin/contact-submissions']
  ].filter(([n]) => n > 0);
