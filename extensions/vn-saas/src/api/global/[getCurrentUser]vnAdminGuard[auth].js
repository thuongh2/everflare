import { setContextValue } from '@evershop/evershop/graphql/services';
import { error } from '@evershop/evershop/lib/log';
import { decodeToken } from '@evershop/evershop/lib/util/jwt';
import { one, pool } from '../../lib/core.js';
import { both, routesOf } from '../../services/access.js';
import { accessOf } from '../../services/admin.js';
import { guardData } from '../../services/guardData.js';
import { origin } from '../../services/legal/consent.js';

/**
 * Runs just before EverShop's own permission check on every API call.
 * 1. Re-reads the admin's role, so a role change, a new password or a locked account applies to tokens already issued.
 * 2. Holds a call made by an outside AI to the role its connection was given.
 * 3. Tells the data layer what this person may see.
 * 4. Writes one audit row for each change an admin makes or tries to make.
 */
export default async (request, response, next) => {
  const user = request.getCurrentUser();
  const route = request.currentRoute;
  if (!user || !route || route.access === 'public') {
    next();
    return;
  }
  try {
    const fresh = await one(
      pool,
      `SELECT u.roles, u.vn_tokens_from AS since, r.perms FROM admin_user u LEFT JOIN vn_role r ON u.roles = 'role:' || r.key WHERE u.admin_user_id = $1 AND u.status`,
      [user.admin_user_id]
    );
    const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    const late = fresh?.since && bearer && (decodeToken(bearer)?.iat ?? 0) * 1000 < +fresh.since - 1000;
    if (fresh && !late) {
      const mine = await accessOf(fresh.roles, fresh.perms ?? undefined);
      const access = user.grant
        ? both(mine, await accessOf(user.grant.role === 'owner' ? '*' : `role:${user.grant.role}`))
        : mine;
      request.locals.user = { ...user, storedRoles: fresh.roles, roles: routesOf(access) };
      setContextValue(request, 'vnAccess', access);
      if (route.id === 'adminGraphql') await guardData();
    } else request.locals.user = undefined;
  } catch (e) {
    next(e);
    return;
  }
  if (request.method !== 'GET' && route.id !== 'adminGraphql') {
    response.on('finish', () => {
      pool
        .query(
          'INSERT INTO vn_admin_audit (admin_user_id, admin_email, route_id, method, path, status_code, ip) VALUES ($1,$2,$3,$4,$5,$6,$7)',
          [
            user.admin_user_id,
            user.grant ? `${user.email} (${user.grant.via})`.slice(0, 255) : user.email,
            route.id,
            request.method,
            request.path,
            response.statusCode,
            origin(request).ip
          ]
        )
        .catch(error);
    });
  }
  next();
};
