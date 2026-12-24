import { fail, hash, integer, one, pool, rows, secret, settings, text, uuid } from '../../lib/core.js';
import { both, routesOf } from '../access.js';
import { accessOf } from '../admin.js';

/** Which roles somebody may hand to an AI: never more than they have. */
export const roleName = stored => (stored === '*' ? 'owner' : String(stored).replace('role:', ''));
export const rolesUnder = stored =>
  stored === '*'
    ? ['viewer', 'support', 'warehouse', 'accountant', 'owner']
    : [...new Set(['viewer', roleName(stored)])];
const stored = role => (role === 'owner' ? '*' : `role:${role}`);
export const checkRole = (role, user) =>
  rolesUnder(user.roles).includes(role)
    ? role
    : fail(403, 'ROLE_TOO_HIGH', 'You cannot give more rights than you have');

/** The signed-in admin with the role as stored; on API calls the guard has already swapped `roles` for a list of routes. */
export const staff = request => {
  const user = request.getCurrentUser();
  return { ...user, roles: user.storedRoles ?? user.roles };
};

/** API routes both the person's present role and the role chosen for this connection allow. */
export const routesBoth = async (userRoles, role) =>
  routesOf(both(await accessOf(userRoles), await accessOf(stored(role))));
export const mcpOn = () => settings().mcpEnabled === true;

export const createConnection = (c, user, { name, role, kind, tokenHash = null, hint = null, days = null }) =>
  one(
    c,
    `INSERT INTO mcp_connection (admin_user_id, name, role, kind, token_hash, token_hint, expires_at)
  VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(days => $7::int)) RETURNING *`,
    [user.admin_user_id, name, role, kind, tokenHash, hint, days]
  );

/** A key for tools that cannot open a browser. Shown once; only its hash is stored. */
export async function createKey(user, body) {
  if (!mcpOn()) fail(409, 'MCP_OFF');
  const role = checkRole(body.role, user);
  const key = secret('evk_');
  const c = await createConnection(pool, user, {
    name: text(body.name, 'name', 100),
    role,
    kind: 'key',
    tokenHash: hash(key),
    hint: key.slice(-4),
    days: integer(body.days, 'days', 1, 365)
  });
  return { id: c.uuid, key };
}

const LIVE = `SELECT c.*, u.uuid AS user_uuid, u.email, u.full_name, u.roles AS user_roles FROM mcp_connection c JOIN admin_user u USING (admin_user_id)
  WHERE c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > now()) AND u.status`;
/** Read again on every request, so taking away a role, an account or a connection works at once. */
async function live(where, value) {
  const c = await one(pool, `${LIVE} AND ${where}`, [value]);
  if (!c) return null;
  await pool.query(
    `UPDATE mcp_connection SET last_used_at = now() WHERE connection_id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`,
    [c.connection_id]
  );
  return {
    id: c.connection_id,
    name: c.name,
    role: c.role,
    routes: await routesBoth(c.user_roles, c.role),
    user: { admin_user_id: c.admin_user_id, uuid: c.user_uuid, email: c.email, full_name: c.full_name }
  };
}
export const byKey = key => live('c.token_hash = $1', hash(key));
export const byUuid = id => live('c.uuid = $1::uuid', id);

const scope = user => (user.roles === '*' ? null : user.admin_user_id); // owners see every connection, others their own
export const listConnections = user =>
  rows(
    pool,
    `SELECT c.uuid AS id, c.name, c.role, c.kind, c.token_hint AS hint, u.email, c.created_at AS "createdAt", c.last_used_at AS "lastUsedAt", c.expires_at AS "expiresAt"
  FROM mcp_connection c JOIN admin_user u USING (admin_user_id) WHERE c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at > now()) AND ($1::int IS NULL OR c.admin_user_id = $1) ORDER BY c.connection_id DESC LIMIT 200`,
    [scope(user)]
  );
export async function revokeConnection(user, id) {
  const c = await one(
    pool,
    'UPDATE mcp_connection SET revoked_at = now(), token_hash = NULL WHERE uuid = $1 AND revoked_at IS NULL AND ($2::int IS NULL OR admin_user_id = $2) RETURNING *',
    [uuid(id), scope(user)]
  );
  if (!c) fail(404, 'NOT_FOUND');
  await forget(pool, c, user.email);
  return { ok: true };
}
async function forget(c, connection, by) {
  if (connection.grant_id)
    await c.query('DELETE FROM mcp_oauth WHERE grant_id = $1 OR (model = $2 AND id = $1)', [
      connection.grant_id,
      'Grant'
    ]);
  await c.query(
    `UPDATE mcp_approval SET status = 'declined', answered_at = now(), answered_by = $2 WHERE connection_id = $1 AND status = 'waiting'`,
    [connection.connection_id, by]
  );
}
/** A new password or a locked account ends the person's AI connections too: whoever got in may have made one. */
export async function revokeAll(c, adminUserId) {
  for (const connection of await rows(
    c,
    'UPDATE mcp_connection SET revoked_at = now(), token_hash = NULL WHERE admin_user_id = $1 AND revoked_at IS NULL RETURNING *',
    [adminUserId]
  ))
    await forget(c, connection, 'system');
}
export { scope };
