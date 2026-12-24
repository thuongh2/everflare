/**
 * What each right opens: admin pages, private API routes and data. One list for the server checks, the menu and the role editor.
 * Everything that is not listed here is for owners only: settings, payment keys, staff, API keys, webhooks, workflows, compliance.
 */
export const PERMS = {
  overview: { pages: ['dashboard'], routes: ['lifetimesales', 'salestatistic'] },
  'orders.view': { pages: ['orderGrid', 'orderEdit'], routes: ['saasAdminOrderPayment', 'listOrderShipments'] },
  'orders.handle': {
    needs: ['orders.view', 'warehouse.view'],
    routes: [
      'saasAdminWarehouseAct',
      'saasAdminParcel',
      'saasAdminSlip',
      'createShipment',
      'updateShipment',
      'updateShipmentByUuid',
      'cancelShipment',
      'voidShipmentLabel',
      'markDelivered',
      'markShipmentDelivered'
    ]
  },
  'orders.cancel': { needs: ['orders.view'], routes: ['cancelOrder', 'updateOrderMetafields'] },
  'warehouse.view': {
    pages: ['saasWarehouse'],
    routes: ['saasAdminWarehouse', 'saasAdminPickList', 'saasAdminStock', 'saasAdminStockMoves', 'saasAdminCod']
  },
  'stock.edit': { needs: ['warehouse.view'], routes: ['saasAdminStockChange'] },
  'payments.view': { pages: ['saasPayments'], routes: ['saasAdminPaymentReview', 'saasAdminPayments'] },
  'payments.edit': {
    needs: ['payments.view', 'orders.view'],
    routes: [
      'saasAdminConfirmOrder',
      'saasAdminRecheckOrder',
      'saasAdminResolvePayment',
      'saasAdminCodSettle',
      'saasAdminPayInvoice',
      'captureOrder'
    ]
  },
  'payments.refund': {
    needs: ['payments.view', 'orders.view'],
    routes: ['saasAdminRefundPayment', 'saasAdminSettleRefund', 'createOrderRefund']
  },
  'einvoices.view': { pages: ['saasEinvoices'], routes: ['saasAdminEinvoices', 'saasAdminEinvoice'] },
  'einvoices.edit': {
    needs: ['einvoices.view'],
    routes: ['saasAdminSaveEinvoice', 'saasAdminIssueEinvoice', 'saasAdminSkipEinvoice', 'saasAdminCreateEinvoice']
  },
  'products.view': {
    pages: [
      'productGrid',
      'productEdit',
      'categoryGrid',
      'categoryEdit',
      'collectionGrid',
      'collectionEdit',
      'attributeGrid',
      'attributeEdit'
    ],
    routes: ['variantSearch']
  },
  'products.edit': {
    needs: ['products.view'],
    files: true,
    pages: ['productNew', 'categoryNew', 'collectionNew', 'attributeNew'],
    routes: [
      'createProduct',
      'updateProduct',
      'deleteProduct',
      'addProductLink',
      'updateProductLink',
      'removeProductLink',
      'createVariantGroup',
      'addVariantItem',
      'unlinkVariant',
      'createCategory',
      'updateCategory',
      'deleteCategory',
      'addProductToCategory',
      'removeProductFromCategory',
      'createCollection',
      'updateCollection',
      'deleteCollection',
      'addProductToCollection',
      'removeProductFromCollection',
      'createAttribute',
      'updateAttribute',
      'deleteAttribute',
      'createAttributeGroup',
      'updateAttributeGroup',
      'deleteAttributeGroup'
    ]
  },
  'customers.view': { pages: ['customerGrid', 'customerEdit'], routes: [] },
  'customers.edit': {
    needs: ['customers.view'],
    routes: [
      'updateCustomer',
      'deleteCustomer',
      'updateCustomerMetafields',
      'createCustomerAddress',
      'updateCustomerAddress',
      'deleteCustomerAddress'
    ]
  },
  requests: {
    pages: ['saasRequests', 'contactSubmissionGrid'],
    routes: [
      'saasAdminRequests',
      'saasAdminRequest',
      'saasAdminDeletions',
      'updateContactSubmission',
      'deleteContactSubmission'
    ]
  },
  marketing: {
    files: true,
    pages: ['couponGrid', 'couponNew', 'couponEdit', 'landingPageGrid', 'landingPageNew', 'landingPageEdit'],
    routes: [
      'createCoupon',
      'updateCoupon',
      'deleteCoupon',
      'createLandingPage',
      'updateLandingPage',
      'deleteLandingPage',
      'duplicateLandingPage'
    ]
  },
  content: {
    files: true,
    pages: [
      'cmsPageGrid',
      'cmsPageNew',
      'cmsPageEdit',
      'widgetGrid',
      'widgetNew',
      'widgetEdit',
      'pageBuilder',
      'pageBuilderEdit',
      'blogPostGrid',
      'blogPostNew',
      'blogPostEdit',
      'blogCategoryGrid',
      'blogCategoryNew',
      'blogCategoryEdit',
      'blogTagGrid',
      'blogTagNew',
      'blogTagEdit',
      'blogCommentGrid'
    ],
    routes: [
      'createCmsPage',
      'updateCmsPage',
      'deleteCmsPage',
      'createWidget',
      'updateWidget',
      'deleteWidget',
      'createBlogPost',
      'updateBlogPost',
      'deleteBlogPost',
      'createBlogCategory',
      'updateBlogCategory',
      'deleteBlogCategory',
      'createBlogTag',
      'updateBlogTag',
      'deleteBlogTag',
      'moderateBlogComment',
      'deleteBlogComment',
      'createChangeset',
      'addChangesetOperation',
      'moveCurrentChange',
      'discardChangeset',
      'publishChangeset',
      'listRolloutPlans',
      'createRolloutPlan',
      'updateRolloutPlan',
      'cancelRolloutPlan',
      'syncRolloutPlan',
      'replaceHomepagePreflight',
      'replaceHomepage'
    ]
  },
  'subscriptions.view': {
    pages: ['saasPlans', 'saasSubscriptions'],
    routes: ['saasAdminPlans', 'saasAdminSubscriptions', 'saasAdminInvoices']
  },
  'subscriptions.edit': { needs: ['subscriptions.view'], routes: ['saasAdminSavePlan', 'saasAdminCancelSubscription'] }
};
const FILES = ['fileBrowser', 'fileUpload', 'imageUpload', 'folderCreate', 'fileRename', 'fileDelete'];

/** For every signed-in person. Each of these answers only about the person, or leaves out what they may not see. */
const EVERYONE = {
  pages: [
    'adminLogin',
    'adminLoginJson',
    'adminLogoutJson',
    'adminStaticAsset',
    'adminNotFound',
    'saasNoAccess',
    'saasOldSettings',
    'saasMcp',
    'saasMcpConnect',
    'saasMcpConsent'
  ],
  routes: [
    'adminGraphql',
    'saasAdminToday',
    'getMetafieldDefinitions',
    'saasAdminAiChat',
    'saasAdminAiAnswer',
    'saasAdminAiConversations',
    'saasAdminAiConversation',
    'saasAdminAiDelete',
    'saasAdminMcp',
    'saasAdminMcpKey',
    'saasAdminMcpRevoke',
    'saasAdminMcpAnswer'
  ]
};

/** The roles that come with the extension. Owners can add their own, see admin.js. */
export const ROLES = {
  owner: '*',
  viewer: [
    'overview',
    'orders.view',
    'warehouse.view',
    'payments.view',
    'einvoices.view',
    'products.view',
    'subscriptions.view'
  ],
  warehouse: ['orders.view', 'orders.handle', 'warehouse.view', 'stock.edit', 'products.view'],
  accountant: [
    'overview',
    'orders.view',
    'warehouse.view',
    'payments.view',
    'payments.edit',
    'payments.refund',
    'einvoices.view',
    'einvoices.edit',
    'products.view',
    'subscriptions.view'
  ],
  support: ['orders.view', 'orders.handle', 'warehouse.view', 'products.view', 'customers.view', 'requests']
};

/** Adds what a right needs to be of use, and drops names that no longer exist. */
export const expand = perms =>
  new Set(perms.filter(p => Object.hasOwn(PERMS, p)).flatMap(p => [p, ...(PERMS[p].needs ?? [])]));
export const NOBODY = { owner: false, perms: new Set() };
export const accessFrom = perms =>
  perms === '*' ? { owner: true, perms: new Set(Object.keys(PERMS)) } : { owner: false, perms: expand(perms ?? []) };
export const both = (a, b) =>
  a.owner ? b : b.owner ? a : { owner: false, perms: new Set([...a.perms].filter(p => b.perms.has(p))) };
export const can = (access, perm) => access?.owner === true || access?.perms?.has(perm) === true;

/** The value EverShop's own permission check understands: '*' or a comma list of routes. */
export const routesOf = access =>
  access.owner
    ? '*'
    : [
        ...EVERYONE.routes,
        ...[...access.perms].flatMap(p => [...PERMS[p].routes, ...(PERMS[p].files ? FILES : [])])
      ].join(',');
export const pageOpen = (access, id) =>
  EVERYONE.pages.includes(id) || access.owner || [...access.perms].some(p => PERMS[p].pages?.includes(id));
/** Only for hiding links. A page that is missing here is still refused. */
const OWNER_PAGES = [
  'storeSetting',
  'customerSetting',
  'catalogSetting',
  'paymentSetting',
  'shippingSetting',
  'shippingProviders',
  'taxSetting',
  'systemSetting',
  'webhookGrid',
  'webhookNew',
  'importGrid',
  'importNew',
  'saasStaff',
  'saasApi',
  'saasSettings',
  'saasXinvoice',
  'saasNotify',
  'saasAi',
  'saasSocial',
  'saasLegal',
  'saasCompliance',
  'saasWorkflows'
];
export const closedPages = access =>
  [...OWNER_PAGES, ...Object.values(PERMS).flatMap(p => p.pages ?? [])].filter(id => !pageOpen(access, id));
export const mayUseFiles = access => access.owner || [...access.perms].some(p => PERMS[p].files);
/** Where somebody lands who may not see the dashboard. */
export const firstPage = access =>
  [
    'dashboard',
    'saasWarehouse',
    'orderGrid',
    'saasPayments',
    'saasEinvoices',
    'saasRequests',
    'productGrid',
    'customerGrid',
    'couponGrid',
    'cmsPageGrid',
    'saasSubscriptions'
  ].find(id => pageOpen(access, id)) ?? 'saasNoAccess';
