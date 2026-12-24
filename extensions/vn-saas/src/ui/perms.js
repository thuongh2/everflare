import { _ } from '@evershop/evershop/lib/locale/translate/_';

/** The rights of services/access.js in the owner's words: [group, [[right, label, what else it means]]]. */
export const permText = () => [
  [
    _('Sales and orders'),
    [
      ['overview', _('Dashboard'), _('Sales figures of the whole store')],
      ['orders.view', _('See orders'), _('With name, phone and address of the customer')],
      ['orders.handle', _('Confirm, pack and ship orders')],
      ['orders.cancel', _('Cancel orders from the order page')]
    ]
  ],
  [
    _('Warehouse'),
    [
      ['warehouse.view', _('See warehouse and stock')],
      ['stock.edit', _('Receive goods and correct stock')]
    ]
  ],
  [
    _('Money and invoices'),
    [
      ['payments.view', _('See payments')],
      ['payments.edit', _('Confirm payments and settle COD')],
      ['payments.refund', _('Refund')],
      ['einvoices.view', _('See e-invoices')],
      ['einvoices.edit', _('Correct and issue e-invoices')]
    ]
  ],
  [
    _('Products'),
    [
      ['products.view', _('See products and categories')],
      ['products.edit', _('Add and change products, prices and categories')]
    ]
  ],
  [
    _('Customers'),
    [
      ['customers.view', _('See customers')],
      ['customers.edit', _('Change and delete customers')],
      ['requests', _('Answer customer requests and messages')]
    ]
  ],
  [
    _('Selling online'),
    [
      ['marketing', _('Discount codes and landing pages')],
      [
        'content',
        _('Pages, blog, widgets and page builder'),
        _('Changes what every visitor sees, the home page included')
      ]
    ]
  ],
  [
    _('Subscriptions'),
    [
      ['subscriptions.view', _('See plans and subscriptions')],
      ['subscriptions.edit', _('Change plans and end subscriptions')]
    ]
  ]
];
export const builtInRoles = () => ({
  owner: [_('Store owner'), _('Everything, including settings, payment keys and staff')],
  accountant: [_('Accountant'), _('Payments, refunds, COD and e-invoices')],
  warehouse: [_('Warehouse staff'), _('Confirm, pack and ship orders, and stock')],
  support: [_('Customer support'), _('Orders, shipping, customers and their requests')],
  viewer: [_('View only'), _('Sales, orders, stock, payments and invoices. Changes nothing.')]
});
