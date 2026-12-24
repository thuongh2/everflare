import { addDays, email, fail, hash, one, pool, rows, secret, settings, text, tx, uuid } from '../lib/core.js';
import { getAccess } from './entitlements.js';

/** The signed-in customer, re-read so a deleted or disabled account stops working at once. */
export async function requireCustomer(request) {
  const id = request.getCurrentCustomer()?.customer_id;
  const customer =
    id &&
    (await one(pool, 'SELECT customer_id, uuid, email, full_name FROM customer WHERE customer_id = $1 AND status = 1', [
      id
    ]));
  return customer || fail(401, 'LOGIN_REQUIRED');
}

/** The organization in the URL, if this customer belongs to it. Others get 404, so ids reveal nothing. */
export async function requireMember(request, allowed = ['owner', 'admin', 'member']) {
  const customer = await requireCustomer(request);
  const org = await one(
    pool,
    `SELECT o.*, m.role FROM saas_organization o
    JOIN saas_organization_member m USING (organization_id) WHERE o.uuid = $1 AND m.customer_id = $2`,
    [uuid(request.params.org), customer.customer_id]
  );
  if (!org) fail(404, 'NOT_FOUND');
  if (!allowed.includes(org.role)) fail(403, 'ROLE_NOT_ALLOWED');
  return { customer, org };
}

export async function requireApiKey(request) {
  const key = request.get('x-saas-key');
  const found =
    key &&
    (await one(pool, 'SELECT organization_id FROM saas_api_key WHERE key_hash = $1 AND revoked_at IS NULL', [
      hash(key)
    ]));
  return found ? found.organization_id : fail(401, 'API_KEY_INVALID');
}

export const publicOrg = o => ({
  id: o.uuid,
  name: o.name,
  legalName: o.legal_name,
  taxCode: o.tax_code,
  address: o.address,
  invoiceEmail: o.invoice_email,
  role: o.role
});

function profile(body) {
  const taxCode = text(body.taxCode, 'taxCode', 14, { required: false });
  if (taxCode && !/^(\d{10}|\d{10}-\d{3}|\d{12})$/.test(taxCode))
    fail(400, 'INVALID_INPUT', 'taxCode must be 10 digits, 10-3 digits or 12 digits');
  const legalName = text(body.legalName, 'legalName', 400, { required: false });
  if (taxCode && !legalName) fail(400, 'INVALID_INPUT', 'legalName is required with taxCode');
  return [
    text(body.name, 'name', 200),
    legalName,
    taxCode,
    text(body.address, 'address', 400, { required: false }),
    body.invoiceEmail ? email(body.invoiceEmail, 'invoiceEmail') : null
  ];
}

export const createOrganization = (customer, body) =>
  tx(async c => {
    const org = await one(
      c,
      `INSERT INTO saas_organization (name, legal_name, tax_code, address, invoice_email)
    VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      profile(body)
    );
    await c.query(`INSERT INTO saas_organization_member VALUES ($1,$2,'owner')`, [
      org.organization_id,
      customer.customer_id
    ]);
    return publicOrg({ ...org, role: 'owner' });
  });
export const updateOrganization = async (org, body) =>
  publicOrg({
    ...(await one(
      pool,
      `UPDATE saas_organization SET name=$1, legal_name=$2, tax_code=$3, address=$4, invoice_email=$5
    WHERE organization_id=$6 RETURNING *`,
      [...profile(body), org.organization_id]
    )),
    role: org.role
  });
export const listOrganizations = async customer =>
  (
    await rows(
      pool,
      `SELECT o.*, m.role FROM saas_organization o
  JOIN saas_organization_member m USING (organization_id) WHERE m.customer_id = $1 ORDER BY o.organization_id`,
      [customer.customer_id]
    )
  ).map(publicOrg);

const lockOrg = (c, id) => c.query('SELECT 1 FROM saas_organization WHERE organization_id = $1 FOR UPDATE', [id]);

async function requireSeat(c, organizationId, includeInvites, now) {
  const { features, access } = await getAccess(c, organizationId);
  const limit = access ? (features.seats ? features.seats.limit : null) : settings().seatsWithoutPlan;
  if (limit === null) return;
  const { n } = await one(
    c,
    `SELECT (SELECT count(*) FROM saas_organization_member WHERE organization_id = $1)
    + (CASE WHEN $2 THEN (SELECT count(*) FROM saas_organization_invite WHERE organization_id = $1 AND expires_at > $3) ELSE 0 END) AS n`,
    [organizationId, includeInvites, now]
  );
  if (Number(n) >= limit) fail(402, 'SEAT_LIMIT_REACHED', `This plan allows ${limit} member(s)`);
}

export const inviteMember = (org, body, now = new Date()) =>
  tx(async c => {
    const to = email(body.email);
    const role = ['admin', 'member'].includes(body.role)
      ? body.role
      : fail(400, 'INVALID_INPUT', 'role must be admin or member');
    if (role === 'admin' && org.role !== 'owner') fail(403, 'ROLE_NOT_ALLOWED');
    await lockOrg(c, org.organization_id);
    await c.query('DELETE FROM saas_organization_invite WHERE organization_id = $1 AND email = $2', [
      org.organization_id,
      to
    ]);
    await requireSeat(c, org.organization_id, true, now);
    const token = secret('inv_');
    const expiresAt = addDays(now, 7);
    await c.query(
      `INSERT INTO saas_organization_invite (organization_id, email, role, token_hash, expires_at) VALUES ($1,$2,$3,$4,$5)`,
      [org.organization_id, to, role, hash(token), expiresAt]
    );
    return { email: to, role, token, expiresAt };
  });

export const acceptInvite = (customer, token, now = new Date()) =>
  tx(async c => {
    const found = await one(c, 'SELECT * FROM saas_organization_invite WHERE token_hash = $1', [
      hash(text(token, 'token', 100))
    ]);
    if (!found) fail(404, 'INVITE_NOT_FOUND');
    await lockOrg(c, found.organization_id);
    // Read again under the lock: a second click must not use the invite twice.
    const invite = await one(
      c,
      'DELETE FROM saas_organization_invite WHERE invite_id = $1 AND expires_at > $2 RETURNING *',
      [found.invite_id, now]
    );
    if (!invite) fail(404, 'INVITE_NOT_FOUND');
    if (invite.email !== customer.email.toLowerCase()) fail(403, 'INVITE_FOR_ANOTHER_EMAIL');
    await requireSeat(c, invite.organization_id, false, now);
    await c.query('INSERT INTO saas_organization_member VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [
      invite.organization_id,
      customer.customer_id,
      invite.role
    ]);
    return publicOrg({
      ...(await one(c, 'SELECT * FROM saas_organization WHERE organization_id = $1', [invite.organization_id])),
      role: invite.role
    });
  });

export const listMembers = org =>
  rows(
    pool,
    `SELECT cu.uuid AS id, cu.email, cu.full_name AS "fullName", m.role
  FROM saas_organization_member m JOIN customer cu USING (customer_id) WHERE organization_id = $1 ORDER BY m.created_at`,
    [org.organization_id]
  );

/** role = null removes the member. An organization always keeps at least one owner. */
export const setMember = (org, actor, memberUuid, role) =>
  tx(async c => {
    if (role !== null && !['owner', 'admin', 'member'].includes(role))
      fail(400, 'INVALID_INPUT', 'role must be owner, admin or member');
    await lockOrg(c, org.organization_id);
    const target = await one(
      c,
      `SELECT m.* FROM saas_organization_member m JOIN customer cu USING (customer_id)
    WHERE organization_id = $1 AND cu.uuid = $2`,
      [org.organization_id, uuid(memberUuid)]
    );
    if (!target) fail(404, 'NOT_FOUND');
    const leaving = role === null && target.customer_id === actor.customer_id;
    const mayManage = org.role === 'owner' || (org.role === 'admin' && role === null && target.role === 'member');
    if (!leaving && !mayManage) fail(403, 'ROLE_NOT_ALLOWED');
    if (target.role === 'owner' && role !== 'owner') {
      const { n } = await one(
        c,
        `SELECT count(*) n FROM saas_organization_member WHERE organization_id = $1 AND role = 'owner'`,
        [org.organization_id]
      );
      if (Number(n) === 1) fail(409, 'LAST_OWNER');
    }
    const key = [org.organization_id, target.customer_id];
    if (role === null)
      await c.query('DELETE FROM saas_organization_member WHERE organization_id = $1 AND customer_id = $2', key);
    else
      await c.query('UPDATE saas_organization_member SET role = $3 WHERE organization_id = $1 AND customer_id = $2', [
        ...key,
        role
      ]);
  });

export async function createApiKey(org, name) {
  const key = secret('sk_');
  const row = await one(
    pool,
    'INSERT INTO saas_api_key (organization_id, name, prefix, key_hash) VALUES ($1,$2,$3,$4) RETURNING uuid',
    [org.organization_id, text(name, 'name', 100), key.slice(0, 9), hash(key)]
  );
  return { id: row.uuid, key };
}
export const listApiKeys = org =>
  rows(
    pool,
    `SELECT uuid AS id, name, prefix, created_at AS "createdAt", revoked_at AS "revokedAt"
  FROM saas_api_key WHERE organization_id = $1 ORDER BY api_key_id`,
    [org.organization_id]
  );
export async function revokeApiKey(org, id) {
  const r = await pool.query(
    'UPDATE saas_api_key SET revoked_at = now() WHERE organization_id = $1 AND uuid = $2 AND revoked_at IS NULL',
    [org.organization_id, uuid(id)]
  );
  if (!r.rowCount) fail(404, 'NOT_FOUND');
}
