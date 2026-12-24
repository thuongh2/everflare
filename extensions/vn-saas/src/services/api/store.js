import { updateProduct } from '@evershop/evershop/catalog/services';
import { resolveRegionName } from '@evershop/evershop/lib/address';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { fail, integer, one, pool, rows, text } from '../../lib/core.js';
import { act, changeStock, moveParcel, STEPS } from '../warehouse.js';

const VARIANT = `(SELECT COALESCE(json_object_agg(a.attribute_name, x.option_text), '{}') FROM product_attribute_value_index x JOIN attribute a USING (attribute_id) JOIN variant_group g ON g.variant_group_id = p.variant_group_id
  WHERE x.product_id = p.product_id AND x.attribute_id IN (g.attribute_one, g.attribute_two, g.attribute_three, g.attribute_four, g.attribute_five))`;
const full = url => (url && !/^https?:/.test(url) ? getBaseUrl() + url : url);

/** ---------- Pages of a list ---------- */
const size = query => (query.limit === undefined ? 50 : integer(Number(query.limit), 'limit', 1, 200));
/** Lists run from the oldest change to the newest, so a partner can go on where it stopped. The mark holds the time and number of the last row. */
const mark = (at, id) => Buffer.from(`${at}|${id}`).toString('base64url');
function from(query) {
  if (query.cursor) {
    const [, at, id] =
      /^([\d-]+[ T][\d:.]+[+-]\d\d(?::\d\d)?)\|(\d{1,10})$/.exec(
        Buffer.from(String(query.cursor), 'base64url').toString()
      ) ?? fail(400, 'INVALID_INPUT', 'cursor is not valid');
    return [at, Number(id)];
  }
  if (!query.updatedSince) return ['-infinity', 0];
  const at = new Date(query.updatedSince);
  return Number.isNaN(+at)
    ? fail(400, 'INVALID_INPUT', 'updatedSince must be a time such as 2026-01-31T08:00:00+07:00')
    : [at.toISOString(), 0];
}
/** One row more than asked tells whether there is a next page. */
const paged = (list, limit, change) => {
  const items = list.slice(0, limit),
    last = items.at(-1);
  return {
    items: items.map(({ _at, _id, ...x }) => change?.(x) ?? x),
    next: list.length > limit ? mark(last._at, last._id) : null
  };
};
const oneOf = (value, names, field) =>
  value === undefined
    ? null
    : names.includes(value)
      ? value
      : fail(400, 'INVALID_INPUT', `${field} must be one of ${names.join(', ')}`);

/** ---------- Products and stock ---------- */
const PRODUCT = `SELECT p.uuid AS id, p.sku, d.name, p.price::float8 AS price, p.weight::float8 AS weight, p.status AS "onSale", CASE WHEN i.manage_stock THEN i.qty::int END AS stock, ${VARIANT} AS options,
    (SELECT cd.name FROM category_description cd WHERE cd.category_description_category_id = p.category_id) AS category, d.url_key,
    (SELECT json_agg(origin_image ORDER BY is_main DESC, product_image_id) FROM product_image WHERE product_image_product_id = p.product_id) AS images, p.updated_at AS "updatedAt", p.updated_at::text AS _at, p.product_id AS _id
  FROM product p JOIN product_description d ON d.product_description_product_id = p.product_id JOIN product_inventory i ON i.product_inventory_product_id = p.product_id`;
const product = ({ url_key: _, images, ...p }) => ({ ...p, images: (images ?? []).map(full) });
export async function products({ query }) {
  const limit = size(query),
    [at, id] = from(query);
  return paged(
    await rows(
      pool,
      `${PRODUCT} WHERE (p.updated_at, p.product_id) > ($1::timestamptz, $2) ORDER BY p.updated_at, p.product_id LIMIT $3`,
      [at, id, limit + 1]
    ),
    limit,
    product
  );
}
const bySku = async sku =>
  (await one(pool, `${PRODUCT} WHERE lower(p.sku) = lower($1)`, [sku])) ??
  fail(404, 'SKU_NOT_FOUND', `There is no product with SKU ${sku}`);
const clean = ({ _at, _id, ...p }) => product(p);
export const getProduct = async ({ params: [sku] }) => clean(await bySku(sku));
export async function changeProduct({ params: [sku], body }) {
  const p = await bySku(sku),
    data = {};
  if (body.name !== undefined) data.name = text(body.name, 'name', 255);
  if (body.price !== undefined) data.price = integer(body.price, 'price', 0, 1e12);
  if (body.onSale !== undefined)
    data.status =
      typeof body.onSale === 'boolean'
        ? Number(body.onSale)
        : fail(400, 'INVALID_INPUT', 'onSale must be true or false');
  if (!Object.keys(data).length) fail(400, 'INVALID_INPUT', 'Send at least one of name, price, onSale');
  try {
    await updateProduct(p.id, data, {});
  } catch (e) {
    fail(409, 'CANNOT_CHANGE', e.message);
  } // for example a product without a package
  return clean(await bySku(sku));
}
export async function stockList({ query }) {
  const limit = size(query),
    after = query.cursor === undefined ? '' : Buffer.from(String(query.cursor), 'base64url').toString();
  const only = query.sku
    ? String(query.sku)
        .split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    : null;
  if (only?.length > 200) fail(400, 'INVALID_INPUT', 'sku takes up to 200 codes');
  const list = await rows(
    pool,
    `SELECT p.sku, i.qty::int AS stock, s.place, COALESCE((SELECT sum(oi.qty)::int FROM order_item oi JOIN vn_fulfilment f ON f.order_id = oi.order_item_order_id WHERE oi.product_id = p.product_id AND f.step IN ('confirm','pick','pack','ready')), 0) AS held
    FROM product p JOIN product_inventory i ON i.product_inventory_product_id = p.product_id LEFT JOIN vn_shelf s ON s.product_id = p.product_id
    WHERE i.manage_stock AND p.sku > $1 AND ($2::text[] IS NULL OR lower(p.sku) = ANY($2)) ORDER BY p.sku LIMIT $3`,
    [after, only, limit + 1]
  );
  const items = list.slice(0, limit);
  return { items, next: list.length > limit ? Buffer.from(items.at(-1).sku).toString('base64url') : null };
}
export async function setStock({ body, by }) {
  if (!Array.isArray(body.items)) fail(400, 'INVALID_INPUT', 'items is required');
  await changeStock(
    { kind: body.kind, note: body.note, lines: body.items.map(i => ({ sku: i?.sku, qty: i?.qty, place: i?.place })) },
    by
  );
  return stockList({ query: { sku: body.items.map(i => i.sku).join(','), limit: 200 } });
}

/** ---------- Orders ---------- */
const ORDER = `SELECT o.order_number AS number, f.step, o.payment_status AS "paymentStatus", o.payment_method AS "paymentMethod", o.currency, o.sub_total::float8 AS subtotal, COALESCE(o.discount_amount, 0)::float8 AS discount, COALESCE(o.shipping_fee_incl_tax, 0)::float8 AS shipping, o.grand_total::float8 AS total,
    o.coupon, o.shipping_note AS note, o.placed_at AS "placedAt", GREATEST(o.updated_at, f.updated_at) AS "updatedAt",
    json_build_object('name', COALESCE(a.recipient, o.customer_full_name), 'email', o.customer_email, 'phone', a.telephone) AS customer,
    CASE WHEN a.order_address_id IS NOT NULL THEN json_build_object('line', concat_ws(', ', nullif(trim(a.address_line_1), ''), nullif(trim(a.address_line_2), ''), nullif(trim(a.locality), '')), 'province', a.administrative_area, 'country', a.country) END AS address,
    (SELECT json_agg(json_build_object('sku', i.product_sku, 'name', i.product_name, 'qty', i.qty, 'price', i.final_price_incl_tax::float8, 'total', i.line_total_with_discount_incl_tax::float8) ORDER BY i.order_item_id) FROM order_item i WHERE i.order_item_order_id = o.order_id) AS items,
    (SELECT json_build_object('id', h.uuid, 'carrier', h.carrier, 'trackingNumber', h.tracking_number, 'status', h.status) FROM shipment h WHERE h.shipment_order_id = o.order_id ORDER BY h.shipment_id DESC LIMIT 1) AS parcel,
    o.uuid AS _uuid, GREATEST(o.updated_at, f.updated_at)::text AS _at, o.order_id AS _id
  FROM "order" o JOIN vn_fulfilment f USING (order_id) LEFT JOIN order_address a ON a.order_address_id = o.shipping_address_id`;
async function order({ _uuid, _at, _id, ...o }) {
  if (o.address?.province)
    o.address.province =
      (await resolveRegionName(o.address.country, 'administrative_area', o.address.province, 'vi').catch(() => null)) ||
      o.address.province;
  return o;
}
export async function orders({ query }) {
  const limit = size(query),
    [at, id] = from(query),
    step = oneOf(query.step, Object.keys(STEPS), 'step');
  const page = paged(
    await rows(
      pool,
      `${ORDER} WHERE (GREATEST(o.updated_at, f.updated_at), o.order_id) > ($1::timestamptz, $2) AND ($3::text IS NULL OR f.step = $3) ORDER BY GREATEST(o.updated_at, f.updated_at), o.order_id LIMIT $4`,
      [at, id, step, limit + 1]
    ),
    limit
  );
  return { items: await Promise.all(page.items.map(order)), next: page.next };
}
const byNumber = async number =>
  (await one(pool, `${ORDER} WHERE o.order_number = $1`, [number])) ??
  fail(404, 'ORDER_NOT_FOUND', `There is no order ${number}`);
export const getOrder = async ({ params: [number] }) => order(await byNumber(number));
const then = work => async call => {
  const o = await byNumber(call.params[0]);
  await work(o, call);
  return getOrder(call);
};
export const nextStep = then((o, { body, by }) =>
  act(
    o._uuid,
    {
      do: 'next',
      step: oneOf(body.from ?? fail(400, 'INVALID_INPUT', 'from is required'), ['confirm', 'pick', 'pack'], 'from')
    },
    by
  )
);
export const cancel = then((o, { body, by }) =>
  act(o._uuid, { do: 'cancel', reason: text(body.reason, 'reason', 200) }, by)
);
export const ship = then((o, { body, by }) =>
  act(
    o._uuid,
    { do: 'send', carrier: body.carrier ?? 'custom', code: text(body.trackingNumber, 'trackingNumber', 60) },
    by
  )
);
export const track = then((o, { body, by }) =>
  o.parcel
    ? moveParcel(o.parcel.id, body.status, body.note, by)
    : fail(409, 'NO_PARCEL', 'This order has not been handed to a carrier yet')
);

/** ---------- Customers ---------- */
export async function customers({ query }) {
  const limit = size(query),
    [at, id] = from(query);
  return paged(
    await rows(
      pool,
      `SELECT c.uuid AS id, c.full_name AS name, c.email, c.status = 1 AS active, c.created_at AS "createdAt", c.updated_at AS "updatedAt", n.orders, n.spent, c.updated_at::text AS _at, c.customer_id AS _id
    FROM customer c, LATERAL (SELECT count(*)::int AS orders, COALESCE(sum(grand_total), 0)::float8 AS spent FROM "order" o WHERE o.customer_id = c.customer_id AND o.status <> 'canceled') n
    WHERE (c.updated_at, c.customer_id) > ($1::timestamptz, $2) ORDER BY c.updated_at, c.customer_id LIMIT $3`,
      [at, id, limit + 1]
    ),
    limit
  );
}
