import { generateToken, TOKEN_TYPES } from '@evershop/evershop/lib/util/jwt';
import { fail, one, pool } from '../../lib/core.js';
import { storeApi } from './tools.js';

/** The store's own API as a member of staff who is not at the keyboard. The token lives a minute; the log shows on whose behalf and through what. */
export async function asAdmin(adminUserId, via) {
  const user = await one(
    pool,
    'SELECT admin_user_id, uuid, email, full_name, 1 AS status, roles FROM admin_user WHERE admin_user_id = $1 AND status',
    [adminUserId]
  );
  const api = async (...args) => {
    if (!user) fail(403, 'NO_ACCOUNT', 'Tài khoản đã bật luồng này không còn hoạt động. Hãy tắt rồi bật lại luồng');
    return storeApi(
      null,
      generateToken({ user: { ...user, grant: { role: 'owner', via } } }, TOKEN_TYPES.ADMIN, 60)
    )(...args);
  };
  return { api, user };
}
