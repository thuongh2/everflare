import { decodeToken } from '@evershop/evershop/lib/util/jwt';
import { one, pool } from '../../lib/core.js';

/** A refresh token given before the password changed or the account was locked gives no new token. EverShop checks the signature next. */
export default async (request, response, next) => {
  try {
    const t = typeof request.body?.refreshToken === 'string' ? decodeToken(request.body.refreshToken) : null;
    const id = Number(t?.user?.admin_user_id);
    const since = Number.isSafeInteger(id)
      ? (await one(pool, 'SELECT vn_tokens_from AS at FROM admin_user WHERE admin_user_id = $1', [id]))?.at
      : null;
    if (since && (t.iat ?? 0) * 1000 < +since - 1000) {
      response.status(401).json({ error: { status: 401, message: 'Log in again' } });
      return;
    }
    next();
  } catch (e) {
    next(e);
  }
};
