import { randomBytes } from 'node:crypto';
import { createUnusablePasswordHash, hashPassword } from '@evershop/evershop/lib/util/passwordHelper';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { email as asEmail, fail, hash, one, pool, rows, secret, text, tx, uuid } from '../lib/core.js';
import { revokeAll } from './mcp/connections.js';
import { accessFrom, NOBODY, PERMS, ROLES, routesOf } from './access.js';

export { ROLES };
const LINK_DAYS = 3;
export const MIN_PASSWORD = 12;

/** ---------- Who may do what ---------- */
/** `stored` is admin_user.roles: '*' or 'role:<key>'. `custom` spares a query when the caller has already joined vn_role. */
export async function accessOf(stored, custom) {
  if (stored === '*') return accessFrom('*');
  const key = String(stored ?? '').replace('role:', '');
  if (key !== 'owner' && Object.hasOwn(ROLES, key)) return accessFrom(ROLES[key]);
  const perms = custom ?? (await one(pool, 'SELECT perms FROM vn_role WHERE key = $1', [key]))?.perms;
  return perms ? accessFrom(perms) : NOBODY;
}
export const routesFor = async stored => routesOf(await accessOf(stored));

/** ---------- Staff ---------- */
const storedAs = role => (role === 'owner' ? '*' : `role:${role}`);
async function checkRole(c, role) {
  if (
    typeof role === 'string' &&
    (Object.hasOwn(ROLES, role) || (await one(c, 'SELECT 1 FROM vn_role WHERE key = $1 FOR SHARE', [role])))
  )
    return role;
  return fail(400, 'INVALID_INPUT', 'role does not exist');
}
/** Someone who can really sign in must stay in charge, so owners who never set a password do not count. */
async function keepOwner(c, user) {
  if (user.roles !== '*' || !user.status) return;
  const { n } = await one(
    c,
    `SELECT count(*)::int n FROM admin_user WHERE roles = '*' AND status AND NOT vn_waiting AND admin_user_id <> $1`,
    [user.admin_user_id]
  );
  if (n === 0) fail(409, 'LAST_OWNER');
}
const change = (id, work) =>
  tx(async c => {
    await c.query('LOCK TABLE admin_user IN SHARE ROW EXCLUSIVE MODE');
    return work(c, (await one(c, 'SELECT * FROM admin_user WHERE uuid = $1', [uuid(id)])) ?? fail(404, 'NOT_FOUND'));
  });
/** Ends every session, every token given before now, and every AI connection. */
const signOut = async (c, id) => {
  await c.query(`DELETE FROM session WHERE sess->>'userID' = $1::text`, [id]);
  await c.query('UPDATE admin_user SET vn_tokens_from = now() WHERE admin_user_id = $1', [id]);
  await revokeAll(c, id);
};
async function newLink(c, user) {
  const token = secret('');
  await c.query(
    `INSERT INTO vn_staff_link (admin_user_id, token_hash, expires_at) VALUES ($1,$2, now() + interval '${LINK_DAYS} days')
    ON CONFLICT (admin_user_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`,
    [user.admin_user_id, hash(token)]
  );
  // After #, so the token never reaches a server log.
  return { link: `${getBaseUrl()}/staff-invite#${token}`, days: LINK_DAYS, email: user.email };
}

export const addStaff = body =>
  tx(async c => {
    const email = asEmail(body.email),
      name = text(body.name, 'name', 100);
    await c.query('LOCK TABLE admin_user IN SHARE ROW EXCLUSIVE MODE');
    const role = await checkRole(c, body.role);
    if (await one(c, 'SELECT 1 FROM admin_user WHERE lower(email) = $1', [email])) fail(409, 'STAFF_EXISTS');
    const user = await one(
      c,
      `INSERT INTO admin_user (email, full_name, password, roles, vn_waiting) VALUES ($1,$2,$3,$4,true) RETURNING *`,
      [email, name, createUnusablePasswordHash(), storedAs(role)]
    );
    return { id: user.uuid, ...(await newLink(c, user)) };
  });
/** A new link to choose a password, for a lost invitation or a lost password. The old password works until the link is used. */
export const staffLink = id =>
  change(id, async (c, user) => (user.status ? newLink(c, user) : fail(409, 'STAFF_LOCKED')));
export const setAdminRole = (id, role) =>
  change(id, async (c, user) => {
    await checkRole(c, role);
    if (role !== 'owner') await keepOwner(c, user);
    await c.query('UPDATE admin_user SET roles = $2 WHERE admin_user_id = $1', [user.admin_user_id, storedAs(role)]);
    return { id: user.uuid, email: user.email, role };
  });
export const setStaffActive = (me, id, active) =>
  change(id, async (c, user) => {
    if (typeof active !== 'boolean') fail(400, 'INVALID_INPUT', 'active must be true or false');
    if (user.admin_user_id === me.admin_user_id) fail(409, 'NOT_YOURSELF');
    if (!active) {
      await keepOwner(c, user);
      await signOut(c, user.admin_user_id);
      await c.query('DELETE FROM vn_staff_link WHERE admin_user_id = $1', [user.admin_user_id]);
    }
    await c.query('UPDATE admin_user SET status = $2 WHERE admin_user_id = $1', [user.admin_user_id, active]);
    return { id: user.uuid, active };
  });
/** Public: the person opens the link and chooses a password. A link works once. */
export async function joinStaff(body) {
  const token = text(body.token, 'token', 200);
  const password = body.password;
  if (typeof password !== 'string' || password.length < MIN_PASSWORD || Buffer.byteLength(password) > 72)
    fail(400, 'WEAK_PASSWORD', `The password must have ${MIN_PASSWORD} to 72 characters`);
  if (!(await one(pool, 'SELECT 1 FROM vn_staff_link WHERE token_hash = $1 AND expires_at > now()', [hash(token)])))
    fail(404, 'LINK_ENDED');
  const hashed = hashPassword(password); // slow on purpose, so not inside the transaction
  return tx(async c => {
    const link =
      (await one(
        c,
        'DELETE FROM vn_staff_link l USING admin_user u WHERE l.token_hash = $1 AND l.expires_at > now() AND u.admin_user_id = l.admin_user_id AND u.status RETURNING u.admin_user_id, u.email',
        [hash(token)]
      )) ?? fail(404, 'LINK_ENDED');
    await c.query('UPDATE admin_user SET password = $2, vn_waiting = false WHERE admin_user_id = $1', [
      link.admin_user_id,
      hashed
    ]);
    await signOut(c, link.admin_user_id);
    return { email: link.email };
  });
}

/** ---------- Roles ---------- */
export const listRoles = async () => [
  ...Object.entries(ROLES).map(([key, perms]) => ({
    key,
    name: null,
    builtIn: true,
    perms: perms === '*' ? Object.keys(PERMS) : perms
  })),
  ...(await rows(pool, 'SELECT key, name, perms FROM vn_role ORDER BY name')).map(r => ({ ...r, builtIn: false }))
];
export async function saveRole(body) {
  const name = text(body.name, 'name', 60);
  const perms =
    Array.isArray(body.perms) &&
    body.perms.length &&
    body.perms.every(p => typeof p === 'string' && Object.hasOwn(PERMS, p))
      ? [...accessFrom(body.perms).perms]
      : fail(400, 'INVALID_INPUT', 'perms must name at least one right');
  if (
    await one(pool, 'SELECT 1 FROM vn_role WHERE lower(name) = lower($1) AND key <> $2', [name, String(body.key ?? '')])
  )
    fail(409, 'ROLE_NAME_USED');
  if (body.key)
    return (
      (await one(pool, 'UPDATE vn_role SET name = $2, perms = $3 WHERE key = $1 RETURNING key, name, perms', [
        String(body.key),
        name,
        perms
      ])) ?? fail(404, 'NOT_FOUND')
    );
  return one(pool, 'INSERT INTO vn_role (key, name, perms) VALUES ($1,$2,$3) RETURNING key, name, perms', [
    `c${randomBytes(6).toString('hex')}`,
    name,
    perms
  ]);
}
export const removeRole = key =>
  tx(async c => {
    const role =
      (await one(c, 'SELECT * FROM vn_role WHERE key = $1 FOR UPDATE', [String(key)])) ?? fail(404, 'NOT_FOUND');
    if (await one(c, 'SELECT 1 FROM admin_user WHERE roles = $1', [`role:${role.key}`])) fail(409, 'ROLE_IN_USE');
    await c.query('DELETE FROM vn_role WHERE key = $1', [role.key]);
    return { ok: true };
  });
export const listAdmins = async me => ({
  staff: (
    await rows(
      pool,
      `SELECT u.uuid AS id, u.email, u.full_name AS "fullName", u.status AS active, u.vn_waiting AS waiting, u.roles, u.admin_user_id = $1 AS me FROM admin_user u ORDER BY u.status DESC, u.admin_user_id`,
      [me.admin_user_id]
    )
  ).map(({ roles, ...u }) => ({ ...u, role: roles === '*' ? 'owner' : roles.replace('role:', '') })),
  roles: await listRoles()
});
export const listAudit = () =>
  rows(
    pool,
    `SELECT audit_id::float8 AS id, admin_email AS "adminEmail", route_id AS "route", method, path, status_code AS "status", ip, created_at AS "at"
  FROM vn_admin_audit ORDER BY audit_id DESC LIMIT 500`
  );
