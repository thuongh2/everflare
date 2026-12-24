import { one, pool } from '../../lib/core.js';

export const WAIT_HOURS = 24;
/** Requests from outside AI apps that a person still has to answer. */
export const approvalsWaiting = async () =>
  (
    await one(
      pool,
      `SELECT count(*)::int AS n FROM mcp_approval a JOIN mcp_connection c USING (connection_id) WHERE a.status = 'waiting' AND a.created_at > now() - interval '${WAIT_HOURS} hours' AND c.revoked_at IS NULL`
    )
  ).n;
