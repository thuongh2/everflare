import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONSTANTS } from '@evershop/evershop/lib/helpers';
import { getNamedType, isListType, isNonNullType, isObjectType } from 'graphql';
import { can } from './access.js';

/**
 * EverShop's admin GraphQL answers every signed-in admin about everything. This puts a check in front of each field of that
 * schema, so it holds for pages, for the browser's own queries, and however a query is written. What somebody may not see comes back empty.
 */
const OWNER = [];
/** Data of these types needs one of these rights. The fields of a type need no entry of their own. */
const TYPES = {
  Order: ['orders.view'],
  OrderItem: ['orders.view'],
  OrderAddress: ['orders.view'],
  PaymentTransaction: ['orders.view'],
  Shipment: ['orders.view'],
  Activity: ['orders.view'],
  UnshippedOrderItem: ['orders.view'],
  Cart: ['orders.view'],
  CartItem: ['orders.view'],
  CartAddress: ['orders.view'],
  Customer: ['customers.view'],
  CustomerAddress: ['customers.view'],
  CustomerGroup: ['customers.view'],
  ContactSubmission: ['requests'],
  ContactSubmissionCustomer: ['requests'],
  Coupon: ['marketing'],
  LandingPage: ['marketing', 'content'],
  BlogComment: ['content'],
  Changeset: ['content'],
  ChangesetOperation: ['content'],
  RolloutPlan: ['content'],
  ImportJob: OWNER,
  Webhook: OWNER,
  WebhookDelivery: OWNER,
  WebhookTopic: OWNER
};
const FIELDS = {
  'Query.adminUser': OWNER,
  'Query.adminUsers': OWNER,
  'Query.bestSellers': ['overview'],
  'Setting.metaData': OWNER
};
const SECRET = /secret|password|accesskey|privatekey|apikey|accountkey|connectionstring/i;
export function needed(type, field) {
  if (SECRET.test(field.name)) return OWNER;
  const name = getNamedType(field.type).name;
  return FIELDS[`${type.name}.${field.name}`] ?? TYPES[name] ?? TYPES[name.replace(/Collection$/, '')] ?? null;
}

/** Stands for an object somebody may not see. Its own fields are empty too, so a screen that reads `orders.items` keeps working. */
const EMPTY = Object.freeze({});
function empty(type) {
  const must = isNonNullType(type),
    inner = must ? type.ofType : type;
  if (isListType(inner)) return [];
  if (isObjectType(inner)) return must || inner.name.endsWith('Collection') ? EMPTY : null;
  if (!must) return null;
  return { Int: 0, Float: 0, Boolean: false, JSON: {} }[inner.name] ?? '';
}

export function protect(schema) {
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith('__')) continue;
    for (const field of Object.values(type.getFields())) {
      const rights = needed(type, field),
        before = field.resolve;
      field.resolve = (source, args, context, info) => {
        if (source === EMPTY) return empty(field.type);
        if (rights && context.vnAccess?.owner !== true && !rights.some(r => can(context.vnAccess, r)))
          return empty(field.type);
        if (before) return before(source, args, context, info);
        const value = source?.[field.name];
        return typeof value === 'function' ? value.call(source, args, context, info) : value;
      };
    }
  }
  return schema;
}

const core = file => import(pathToFileURL(path.join(CONSTANTS.MODULESPATH, 'graphql/services', file)).href);
const done = new WeakSet();
/**
 * Every admin request waits for this, so no query can run before the checks are in place. A page gives its request: in
 * development EverShop builds a new schema for each one. The GraphQL address always uses the first schema.
 */
export async function guardData(request) {
  const schema = request
    ? await (await core('getRequestSchema.js')).getRequestSchema(request)
    : (await core('buildSchema.js')).default;
  if (done.has(schema)) return;
  done.add(schema);
  protect(schema);
}
