import { can } from './access.js';
import { approvalsWaiting } from './mcp/approvals.js';
import { fail, one, pool, rows } from '../lib/core.js';

const VN = `'Asia/Ho_Chi_Minh'`;
const LOW = 2;
const TODO = {
  'orders.view': ['ship', 'collect', 'transfers'],
  'einvoices.view': ['einvoices'],
  'payments.view': ['payments', 'refunds'],
  requests: ['requests', 'deletions', 'messages'],
  'products.view': ['low']
};
const RANGES = { 7: ['day', 7], 30: ['day', 30], 12: ['month', 12] };

/** Dashboard: what needs doing, and sales by Vietnamese calendar day. Canceled orders never count as sales. */
export async function today(range = '7', access = { owner: true }) {
  const may = right => can(access, right);
  const [unit, length] = RANGES[range] ?? fail(400, 'INVALID_INPUT', 'range must be 7, 30 or 12');
  // "pending" is an order whose online payment has not arrived: it is not a sale yet and must not be shipped.
  const sale = `o.status <> 'canceled' AND o.payment_status <> 'pending' AND o.currency = 'VND'`;
  const [sales, figures, todo, low] = await Promise.all([
    rows(
      pool,
      `WITH d AS (SELECT generate_series(date_trunc('${unit}', now() AT TIME ZONE ${VN}) - interval '${length - 1} ${unit}', date_trunc('${unit}', now() AT TIME ZONE ${VN}), interval '1 ${unit}') AS at)
      SELECT to_char(d.at, 'YYYY-MM-DD') AS day, COALESCE(sum(o.grand_total), 0)::float8 AS total, count(o.order_id)::int AS orders
      FROM d LEFT JOIN "order" o ON date_trunc('${unit}', o.created_at AT TIME ZONE ${VN}) = d.at AND ${sale} GROUP BY d.at ORDER BY d.at`
    ),
    one(
      pool,
      `WITH s AS (SELECT o.grand_total, (o.created_at AT TIME ZONE ${VN})::date AS day, (now() AT TIME ZONE ${VN})::date AS today FROM "order" o WHERE ${sale} AND o.created_at > now() - interval '35 days')
      SELECT COALESCE(sum(grand_total) FILTER (WHERE day = today), 0)::float8 AS today, count(*) FILTER (WHERE day = today)::int AS orders,
        COALESCE(sum(grand_total) FILTER (WHERE day = today - 1), 0)::float8 AS yesterday,
        COALESCE(sum(grand_total) FILTER (WHERE day >= date_trunc('month', today)), 0)::float8 AS month FROM s`
    ),
    one(
      pool,
      `SELECT (SELECT count(*) FROM "order" WHERE shipment_status = 'pending' AND payment_status <> 'pending' AND status NOT IN ('canceled', 'closed', 'completed'))::int AS ship,
      (SELECT count(*) FROM "order" WHERE payment_status = 'cod_pending' AND shipment_status = 'delivered')::int AS collect,
      (SELECT count(*) FROM saas_einvoice WHERE status IN ('draft', 'error', 'needs_review'))::int AS einvoices,
      (SELECT count(*) FROM saas_payment WHERE status = 'review')::int AS payments,
      (SELECT count(*) FROM "order" WHERE payment_status = 'bank_transfer_pending' AND status <> 'canceled')::int AS transfers,
      (SELECT count(*) FROM saas_refund WHERE status = 'sending' AND created_at < now() - interval '1 day')::int AS refunds,
      (SELECT count(*) FROM vn_request WHERE status IN ('new', 'working'))::int AS requests,
      (SELECT count(*) FROM vn_deletion_request WHERE status = 'pending')::int AS deletions,
      (SELECT count(*) FROM contact_submission WHERE status = 'unread')::int AS messages,
      (SELECT count(*) FROM product p JOIN product_inventory i ON i.product_inventory_product_id = p.product_id WHERE p.status AND i.manage_stock AND i.qty <= ${LOW})::int AS low`
    ),
    rows(
      pool,
      `SELECT p.uuid AS id, d.name, i.qty, (SELECT string_agg(x.option_text, ', ' ORDER BY x.attribute_id) FROM product_attribute_value_index x JOIN variant_group g ON g.variant_group_id = p.variant_group_id
        WHERE x.product_id = p.product_id AND x.attribute_id IN (g.attribute_one, g.attribute_two, g.attribute_three, g.attribute_four, g.attribute_five)) AS variant
      FROM product p JOIN product_inventory i ON i.product_inventory_product_id = p.product_id JOIN product_description d ON d.product_description_product_id = p.product_id
      WHERE p.status AND i.manage_stock AND i.qty <= ${LOW} ORDER BY i.qty, d.name, p.sku LIMIT 6`
    )
  ]);
  todo.approvals = access.owner ? await approvalsWaiting() : 0;
  for (const [right, keys] of Object.entries(TODO)) if (!may(right)) for (const k of keys) todo[k] = 0;
  // For the bell: only the times, because not every role may read what the customers wrote.
  const asked = !may('requests')
    ? []
    : (
        await rows(
          pool,
          `SELECT created_at AS at FROM vn_request WHERE status = 'new' UNION ALL SELECT requested_at FROM vn_deletion_request WHERE status = 'pending' ORDER BY 1 DESC LIMIT 20`
        )
      ).map(r => +r.at);
  return {
    sales: may('overview') ? sales : [],
    unit,
    figures: may('overview') ? figures : null,
    todo,
    low: may('products.view') ? low : [],
    asked
  };
}
