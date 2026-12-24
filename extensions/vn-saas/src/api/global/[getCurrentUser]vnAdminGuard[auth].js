import { error } from '@evershop/evershop/lib/log';
import { one, pool } from '../../lib/core.js';
import { origin } from '../../services/legal/consent.js';
import { routesFor } from '../../services/admin.js';
import { routesBoth } from '../../services/mcp/connections.js';

/**
 * Runs just before EverShop's own permission check on every API call.
 * 1. Re-reads the admin's role, so a role change or a disabled account applies to tokens already issued.
 * 2. Holds a call made by an outside AI to the role its connection was given.
 * 3. Writes one audit row for each change an admin makes or tries to make.
 */
export default async (request, response, next) => {
  const user = request.getCurrentUser();
  const route = request.currentRoute;
  if (!user || !route || route.access === 'public') {
    next();
    return;
  }
  const fresh = await one(pool, 'SELECT roles FROM admin_user WHERE admin_user_id = $1 AND status', [
    user.admin_user_id
  ]);
  request.locals.user = fresh
    ? {
        ...user,
        storedRoles: fresh.roles,
        roles: user.grant ? routesBoth(fresh.roles, user.grant.role) : routesFor(fresh.roles)
      }
    : undefined;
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
