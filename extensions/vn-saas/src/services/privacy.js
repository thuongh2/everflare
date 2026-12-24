import { addConsent } from './legal/consent.js';
import { requestsOf } from './legal/requests.js';
import { fail, one, pool, rows, settings, text, tx, uuid } from '../lib/core.js';

const PURPOSES = ['marketing', 'analytics', 'data_processing'];

/** ---------- Consent: every change is a new row, so the history can be shown later ---------- */
export async function recordConsent(customer, body, request) {
  if (!PURPOSES.includes(body.purpose)) fail(400, 'INVALID_INPUT', `purpose must be one of ${PURPOSES.join(', ')}`);
  if (typeof body.granted !== 'boolean') fail(400, 'INVALID_INPUT', 'granted must be true or false');
  await addConsent(
    {
      purpose: body.purpose,
      granted: body.granted,
      version: text(body.policyVersion, 'policyVersion', 50),
      source: 'account',
      customerId: customer.customer_id,
      email: customer.email
    },
    request
  );
  return currentConsent(customer.customer_id);
}
export const currentConsent = id =>
  rows(
    pool,
    `SELECT DISTINCT ON (purpose) purpose, granted, policy_version AS "policyVersion", created_at AS "at"
  FROM vn_consent WHERE customer_id = $1 ORDER BY purpose, consent_id DESC`,
    [id]
  );

/** ---------- Export ---------- */
export async function exportData(customer) {
  const id = [customer.customer_id];
  const [
    profile,
    addresses,
    orders,
    items,
    orderAddresses,
    consents,
    organizations,
    comments,
    signIns,
    logins,
    requests
  ] = await Promise.all([
    one(pool, 'SELECT uuid, email, full_name, created_at, meta_data FROM customer WHERE customer_id = $1', id),
    rows(pool, 'SELECT * FROM customer_address WHERE customer_id = $1', id),
    rows(
      pool,
      `SELECT uuid, order_number, status, currency, grand_total, customer_email, customer_full_name, shipping_note, created_at FROM "order" WHERE customer_id = $1 ORDER BY order_id`,
      id
    ),
    rows(
      pool,
      `SELECT o.order_number, i.product_sku, i.product_name, i.qty, i.line_total_with_discount_incl_tax AS total FROM order_item i JOIN "order" o ON o.order_id = i.order_item_order_id WHERE o.customer_id = $1`,
      id
    ),
    rows(
      pool,
      `SELECT o.order_number, a.* FROM order_address a JOIN "order" o ON a.order_address_id IN (o.shipping_address_id, o.billing_address_id) WHERE o.customer_id = $1`,
      id
    ),
    rows(
      pool,
      'SELECT purpose, granted, policy_version, created_at FROM vn_consent WHERE customer_id = $1 ORDER BY consent_id',
      id
    ),
    rows(
      pool,
      'SELECT o.name, m.role, m.created_at FROM saas_organization_member m JOIN saas_organization o USING (organization_id) WHERE customer_id = $1',
      id
    ),
    rows(pool, 'SELECT comment, created_at FROM blog_comment WHERE customer_id = $1', id),
    rows(pool, 'SELECT provider, subject, created_at FROM customer_identity WHERE customer_id = $1', id),
    rows(
      pool,
      `SELECT event, method, ip, user_agent, at FROM vn_login_log WHERE kind = 'customer' AND lower(email) = lower($1) AND event <> 'failed' ORDER BY login_id DESC LIMIT 1000`,
      [customer.email]
    ),
    requestsOf(customer)
  ]);
  return {
    exportedAt: new Date(),
    profile,
    addresses,
    orders,
    orderItems: items,
    orderAddresses,
    consents,
    organizations,
    blogComments: comments,
    signInAccounts: signIns,
    signIns: logins,
    requests
  };
}

/** ---------- Deletion ---------- */
async function requireDeletable(c, customerId) {
  const blocked = await one(
    c,
    `SELECT o.name FROM saas_organization_member m JOIN saas_organization o USING (organization_id)
    WHERE m.customer_id = $1 AND m.role = 'owner'
      AND NOT EXISTS (SELECT 1 FROM saas_organization_member x WHERE x.organization_id = m.organization_id AND x.role = 'owner' AND x.customer_id <> $1)
      AND (EXISTS (SELECT 1 FROM saas_organization_member x WHERE x.organization_id = m.organization_id AND x.customer_id <> $1)
        OR EXISTS (SELECT 1 FROM saas_subscription s WHERE s.organization_id = m.organization_id AND s.status <> 'canceled')) LIMIT 1`,
    [customerId]
  );
  if (blocked) fail(409, 'ORGANIZATION_NEEDS_OWNER', `Transfer or close "${blocked.name}" first`);
}
export const requestDeletion = customer =>
  tx(async c => {
    await requireDeletable(c, customer.customer_id);
    const r = await one(
      c,
      'INSERT INTO vn_deletion_request (customer_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING uuid AS id, status',
      [customer.customer_id]
    );
    return r ?? fail(409, 'ALREADY_REQUESTED');
  });
export async function withdrawDeletion(customer) {
  const r = await pool.query(
    `UPDATE vn_deletion_request SET status = 'withdrawn' WHERE customer_id = $1 AND status = 'pending'`,
    [customer.customer_id]
  );
  if (!r.rowCount) fail(404, 'NOT_FOUND');
}
export const listDeletions = () =>
  rows(
    pool,
    `SELECT r.uuid AS id, r.status, cu.email, r.requested_at AS "requestedAt", r.requested_at + interval '20 days' AS "due", r.processed_at AS "processedAt", r.completed_at AS "completedAt"
  FROM vn_deletion_request r LEFT JOIN customer cu USING (customer_id) ORDER BY r.request_id DESC LIMIT 200`
  );

const BLANK_ADDRESS = `recipient = NULL, given_name = NULL, family_name = NULL, telephone = NULL, address_line_1 = NULL, address_line_2 = NULL, address_line_3 = NULL,
  organization = NULL, postal_code = NULL, sorting_code = NULL, dependent_locality = NULL, locality = NULL, extra = NULL`;

/** Remove names and contact details from orders older than the retention period. Amounts and items stay. */
async function scrubOldOrders(c, customerId, now) {
  const args = [customerId, now, `${Math.max(3, settings().orderRetentionYears)} years`];
  const old = `customer_id = $1 AND created_at <= $2::timestamptz - $3::interval`;
  await c.query(
    `UPDATE order_address SET ${BLANK_ADDRESS} WHERE order_address_id IN (
    SELECT unnest(ARRAY[shipping_address_id, billing_address_id]) FROM "order" WHERE ${old})`,
    args
  );
  await c.query(
    `UPDATE saas_einvoice SET data = NULL WHERE order_id IN (SELECT order_id FROM "order" WHERE ${old})`,
    args
  );
  await c.query(
    `UPDATE "order" SET customer_email = NULL, customer_full_name = NULL, shipping_note = NULL WHERE ${old}`,
    args
  );
  const { n } = await one(c, `SELECT count(*) n FROM "order" WHERE customer_id = $1 AND NOT (${old})`, args);
  return Number(n);
}

export const processDeletion = (id, adminUserId, now = new Date()) =>
  tx(async c => {
    const request = await one(c, `SELECT * FROM vn_deletion_request WHERE uuid = $1 FOR UPDATE`, [uuid(id)]);
    if (!request) fail(404, 'NOT_FOUND');
    if (request.status !== 'pending') fail(409, 'ALREADY_PROCESSED');
    const cid = request.customer_id;
    await requireDeletable(c, cid);
    const customer = await one(c, 'SELECT email FROM customer WHERE customer_id = $1 FOR UPDATE', [cid]);
    await c.query(
      `UPDATE cart_address SET ${BLANK_ADDRESS} WHERE cart_address_id IN (SELECT unnest(ARRAY[shipping_address_id, billing_address_id]) FROM cart WHERE customer_id = $1)`,
      [cid]
    );
    await c.query(
      `UPDATE cart SET customer_email = NULL, customer_full_name = NULL, user_ip = NULL, shipping_note = NULL, sid = NULL, status = FALSE WHERE customer_id = $1`,
      [cid]
    );
    await c.query(`UPDATE "order" SET user_ip = NULL, user_agent = NULL, sid = NULL WHERE customer_id = $1`, [cid]);
    await c.query(
      `UPDATE blog_comment SET name = 'Đã xóa', email = 'deleted@invalid', customer_id = NULL WHERE customer_id = $1`,
      [cid]
    );
    await c.query(`DELETE FROM session WHERE sess->>'customerID' = $1`, [String(cid)]);
    await c.query('DELETE FROM ai_conversation WHERE customer_id = $1', [cid]);
    // The answers stay as proof, without what identifies the person.
    await c.query('UPDATE vn_consent SET email = NULL, ip = NULL, user_agent = NULL WHERE customer_id = $1', [cid]);
    if (customer) {
      await c.query('DELETE FROM saas_organization_invite WHERE email = lower($1)', [customer.email]);
      await c.query('UPDATE saas_organization SET invoice_email = NULL WHERE invoice_email = lower($1)', [
        customer.email
      ]);
      await c.query('DELETE FROM customer WHERE customer_id = $1', [cid]); // addresses, memberships and reset tokens go with it
    }
    const retained = await scrubOldOrders(c, cid, now);
    await c.query(
      'UPDATE vn_deletion_request SET status = $2, processed_at = $3, processed_by = $4, completed_at = $5 WHERE request_id = $1',
      [request.request_id, retained ? 'retained' : 'completed', now, adminUserId, retained ? null : now]
    );
    return { status: retained ? 'retained' : 'completed', ordersRetained: retained };
  });

/** Cron: finish deletions once the last order passes the retention period. */
export async function finishRetained(now = new Date()) {
  for (const r of await rows(pool, `SELECT * FROM vn_deletion_request WHERE status = 'retained'`)) {
    await tx(async c => {
      if (!(await scrubOldOrders(c, r.customer_id, now)))
        await c.query(`UPDATE vn_deletion_request SET status = 'completed', completed_at = $2 WHERE request_id = $1`, [
          r.request_id,
          now
        ]);
    });
  }
}
