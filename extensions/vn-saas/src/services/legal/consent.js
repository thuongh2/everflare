import { fail, one, pool, rows, uuid } from '../../lib/core.js';
import { termsVersion } from './policies.js';

/**
 * Where a request came from. The number of proxies in front (TRUST_PROXY_HOPS, 1 by default) decides whether `request.ip` is the visitor.
 * Through a proxy the visitor's port is only known when the proxy passes it as X-Client-Port; otherwise it is left empty rather than wrong.
 */
export function origin(request) {
  const proxied = request?.ip !== request?.socket?.remoteAddress;
  const port = Number(proxied ? request.get('x-client-port') : request?.socket?.remotePort);
  return {
    ip: request?.ip?.replace(/^::ffff:/, '').slice(0, 64) ?? null,
    port: port > 0 && port < 65536 ? port : null,
    agent: request?.get?.('user-agent')?.slice(0, 400) ?? null
  };
}

/** One row for each purpose and each change; rows are never edited, so they can be shown as proof. */
export async function addConsent(
  { purpose, granted, version, source, customerId = null, email = null, cartId = null, visitor = null },
  request,
  c = pool
) {
  const o = origin(request);
  await c.query(
    `INSERT INTO vn_consent (customer_id, email, cart_id, visitor, purpose, granted, policy_version, source, ip, user_agent) VALUES ($1,lower($2),$3,$4,$5,$6,$7,$8,$9,$10)`,
    [customerId, email, cartId, visitor, purpose, granted, version, source, o.ip, o.agent]
  );
}
/** The newest answer about advertising, from the account or from the same email address. No answer means no. */
export const mayAdvertise = async (email, customerId) =>
  (
    await one(
      pool,
      `SELECT granted FROM vn_consent WHERE purpose = 'marketing' AND (customer_id = $2 OR lower(email) = lower($1)) ORDER BY consent_id DESC LIMIT 1`,
      [email ?? '', customerId ?? null]
    )
  )?.granted === true;

/** Sign-up: the box must be ticked once the store has published its terms. */
export async function checkSignUp(request) {
  const { vnTerms, vnMarketing } = request.body;
  delete request.body.vnTerms;
  delete request.body.vnMarketing;
  if (request.getCurrentUser?.()) return null; // an admin adds the customer
  const version = await termsVersion();
  if (version && vnTerms !== true) fail(400, 'TERMS_NEEDED');
  return { version, marketing: vnMarketing === true };
}
export async function keepSignUp(customer, answer, source, request) {
  if (!answer) return;
  const base = { source, customerId: customer.customer_id ?? customer.insertId, email: customer.email };
  if (answer.version) await addConsent({ ...base, purpose: 'terms', granted: true, version: answer.version }, request);
  if (answer.marketing)
    await addConsent({ ...base, purpose: 'marketing', granted: true, version: answer.version ?? 'none' }, request);
}

/** Checkout: each tick is saved at once, tied to the cart. */
export async function tickCheckout(request) {
  const { cartId, purpose, granted } = request.body;
  if (!['terms', 'marketing'].includes(purpose) || typeof granted !== 'boolean')
    fail(400, 'INVALID_INPUT', 'purpose or granted is not valid');
  const cart = await one(pool, 'SELECT uuid FROM cart WHERE uuid = $1 AND status', [uuid(cartId)]);
  if (!cart) fail(404, 'NOT_FOUND');
  await addConsent(
    { purpose, granted, version: (await termsVersion()) ?? 'none', source: 'checkout', cartId: cart.uuid },
    request
  );
  return { purpose, granted };
}
/** No order without agreement to the current terms. The buyer's email is only certain now, so it is added here. */
export async function checkOrder(cartId) {
  const version = await termsVersion();
  if (!/^[0-9a-f-]{36}$/i.test(cartId ?? '')) return; // EverShop answers this itself
  if (version) {
    const last = await one(
      pool,
      `SELECT granted, policy_version FROM vn_consent WHERE cart_id = $1 AND purpose = 'terms' ORDER BY consent_id DESC LIMIT 1`,
      [cartId]
    );
    if (!last?.granted || last.policy_version !== version) fail(400, 'TERMS_NEEDED');
  }
  await pool.query(
    `UPDATE vn_consent v SET email = lower(c.customer_email), customer_id = c.customer_id FROM cart c WHERE c.uuid::text = v.cart_id AND v.cart_id = $1 AND v.email IS NULL`,
    [cartId]
  );
}
/** The answer to the statistics question of a visitor who may not be signed in. */
export async function answerCookies(request) {
  const { visitor, granted } = request.body;
  if (typeof granted !== 'boolean') fail(400, 'INVALID_INPUT', 'granted must be true or false');
  await addConsent(
    {
      purpose: 'analytics',
      granted,
      version: (await termsVersion()) ?? 'none',
      source: 'cookie',
      visitor: uuid(visitor),
      customerId: request.getCurrentCustomer()?.customer_id ?? null
    },
    request
  );
}
/** Proof for one person, for the person or an authority. */
export const consentsOf = email =>
  rows(
    pool,
    `SELECT v.consent_id::float8 AS id, v.purpose, v.granted, v.policy_version AS "version", v.source, v.ip, v.created_at AS "at" FROM vn_consent v LEFT JOIN customer c USING (customer_id) WHERE lower(v.email) = lower($1) OR lower(c.email) = lower($1) ORDER BY v.consent_id DESC LIMIT 200`,
    [email]
  );
