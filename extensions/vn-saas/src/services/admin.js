import { fail, one, pool, rows, tx, uuid } from '../lib/core.js';

/** Each role is the exact list of private API routes it may call. Anything not listed is refused. */
const VIEW = [
  'adminGraphql',
  'saasAdminToday',
  'saasAdminAiChat',
  'saasAdminAiAnswer',
  'saasAdminAiConversations',
  'saasAdminAiConversation',
  'saasAdminAiDelete',
  'saasAdminEinvoices',
  'saasAdminEinvoice',
  'saasAdminPaymentReview',
  'saasAdminPayments',
  'saasAdminOrderPayment',
  'saasAdminWarehouse',
  'saasAdminPickList',
  'saasAdminStock',
  'saasAdminStockMoves',
  'saasAdminCod',
  'saasAdminPlans',
  'saasAdminSubscriptions',
  'saasAdminInvoices',
  'saasAdminMcp',
  'saasAdminMcpKey',
  'saasAdminMcpRevoke',
  'saasAdminMcpAnswer'
];
export const ROLES = {
  owner: '*',
  viewer: VIEW,
  warehouse: [
    ...VIEW,
    'saasAdminWarehouseAct',
    'saasAdminParcel',
    'saasAdminSlip',
    'saasAdminStockChange',
    'createShipment',
    'updateShipment',
    'updateShipmentByUuid',
    'markDelivered',
    'markShipmentDelivered'
  ],
  accountant: [
    ...VIEW,
    'saasAdminCodSettle',
    'saasAdminPayInvoice',
    'saasAdminConfirmOrder',
    'saasAdminRecheckOrder',
    'saasAdminRefundPayment',
    'saasAdminSettleRefund',
    'saasAdminResolvePayment',
    'saasAdminSaveEinvoice',
    'saasAdminIssueEinvoice',
    'saasAdminSkipEinvoice',
    'saasAdminCreateEinvoice',
    'captureOrder',
    'createOrderRefund'
  ],
  support: [
    ...VIEW,
    'saasAdminWarehouseAct',
    'saasAdminParcel',
    'saasAdminSlip',
    'createShipment',
    'updateShipment',
    'updateShipmentByUuid',
    'markDelivered',
    'markShipmentDelivered',
    'saasAdminDeletions',
    'saasAdminRequests',
    'saasAdminRequest'
  ]
};

/** The value EverShop's own permission check understands: '*' or a comma list of routes. */
export const routesFor = stored => (stored === '*' ? '*' : String(ROLES[stored.replace('role:', '')] ?? 'none'));

export const setAdminRole = (id, role) =>
  tx(async c => {
    if (!Object.hasOwn(ROLES, role)) fail(400, 'INVALID_INPUT', `role must be one of ${Object.keys(ROLES).join(', ')}`);
    await c.query('LOCK TABLE admin_user IN SHARE ROW EXCLUSIVE MODE');
    const user = await one(c, 'SELECT * FROM admin_user WHERE uuid = $1', [uuid(id)]);
    if (!user) fail(404, 'NOT_FOUND');
    if (role !== 'owner' && user.roles === '*') {
      const { n } = await one(
        c,
        `SELECT count(*) n FROM admin_user WHERE roles = '*' AND status AND admin_user_id <> $1`,
        [user.admin_user_id]
      );
      if (Number(n) === 0) fail(409, 'LAST_OWNER');
    }
    await c.query('UPDATE admin_user SET roles = $2 WHERE admin_user_id = $1', [
      user.admin_user_id,
      role === 'owner' ? '*' : `role:${role}`
    ]);
    return { id: user.uuid, email: user.email, role };
  });
export const listAdmins = async () =>
  (
    await rows(
      pool,
      'SELECT uuid AS id, email, full_name AS "fullName", status AS active, roles FROM admin_user ORDER BY admin_user_id'
    )
  ).map(({ roles, ...u }) => ({ ...u, role: roles === '*' ? 'owner' : roles.replace('role:', '') }));
export const listAudit = () =>
  rows(
    pool,
    `SELECT audit_id::float8 AS id, admin_email AS "adminEmail", route_id AS "route", method, path, status_code AS "status", ip, created_at AS "at"
  FROM vn_admin_audit ORDER BY audit_id DESC LIMIT 500`
  );
