import { error } from '@evershop/evershop/lib/log';
import { fail, hash, integer, one, pool, rows, secret, text, uuid } from '../../lib/core.js';
import { SCOPES } from './operations.js';

const LIVE = 'revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())';

/** The key of this call. Read again every time, so a key that was taken back stops at once. */
export async function whoCalls(request) {
  const given = /^Bearer (vnk_\S+)$/.exec(request.get('authorization') ?? '')?.[1];
  const key = given && (await one(pool, `SELECT * FROM vn_api_key WHERE key_hash = $1 AND ${LIVE}`, [hash(given)]));
  if (!key) fail(401, 'API_KEY_INVALID', 'Send a valid key: Authorization: Bearer vnk_...');
  return key;
}
/** Notes the call after it ended. Reads that went well are too many to keep one by one. */
export function note(key, { method, path, status, code, ip }) {
  const done =
    method === 'GET' && status < 400
      ? pool.query(
          `UPDATE vn_api_key SET last_used_at = now() WHERE key_id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '1 minute')`,
          [key.key_id]
        )
      : pool.query(
          `WITH used AS (UPDATE vn_api_key SET last_used_at = now() WHERE key_id = $1), old AS (DELETE FROM vn_api_call WHERE at < now() - interval '90 days')
        INSERT INTO vn_api_call (key_id, method, path, status, code, ip) VALUES ($1,$2,$3,$4,$5,$6)`,
          [key.key_id, method, path.slice(0, 300), status, code ?? null, ip ?? null]
        );
  return done.catch(error);
}

/** Shown once; only its hash is stored. */
export async function createApiKey(user, body) {
  const scopes = [...new Set(Array.isArray(body.scopes) ? body.scopes : [])];
  if (!scopes.length || scopes.some(s => !Object.hasOwn(SCOPES, s)))
    fail(400, 'INVALID_INPUT', `scopes must be some of ${Object.keys(SCOPES).join(', ')}`);
  const days = body.days === 0 ? null : integer(body.days, 'days', 1, 730);
  const key = secret('vnk_');
  const k = await one(
    pool,
    `INSERT INTO vn_api_key (name, scopes, key_hash, hint, created_by, expires_at) VALUES ($1,$2,$3,$4,$5, now() + make_interval(days => $6::int)) RETURNING uuid`,
    [text(body.name, 'name', 100), scopes, hash(key), key.slice(-4), user.email, days]
  );
  return { id: k.uuid, key };
}
export async function revokeApiKey(id) {
  return (await one(
    pool,
    'UPDATE vn_api_key SET revoked_at = now() WHERE uuid = $1 AND revoked_at IS NULL RETURNING 1',
    [uuid(id)]
  ))
    ? { ok: true }
    : fail(404, 'NOT_FOUND');
}
export const listApiKeys = async () => ({
  scopes: Object.entries(SCOPES).map(([id, label]) => ({ id, label })),
  keys: await rows(
    pool,
    `SELECT uuid AS id, name, scopes, hint, created_by AS "createdBy", created_at AS "createdAt", last_used_at AS "lastUsedAt", expires_at AS "expiresAt" FROM vn_api_key WHERE ${LIVE} ORDER BY key_id DESC`
  ),
  calls: await rows(
    pool,
    `SELECT c.call_id::float8 AS id, k.name, c.method, c.path, c.status, c.code, c.ip, c.at FROM vn_api_call c JOIN vn_api_key k USING (key_id) ORDER BY c.call_id DESC LIMIT 50`
  )
});
