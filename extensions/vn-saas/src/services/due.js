import { one, pool, rows, settings } from '../lib/core.js';
import { cronOf } from './flow/definition.js';
import { DEMO_CARRIER, demoOn } from './demo.js';
import { CHANNELS, channelReady } from './notify/channels.js';
import { PROVIDERS } from './pay/providers.js';

/** The older something is, the less often it is asked about: after half its age again, between `min` minutes and 12 hours. */
const less = born => `now() + LEAST(interval '12 hours', GREATEST(make_interval(mins => $1), (now() - ${born}) / 2))`;

/**
 * When does the next timed job have something to do? Used by the Cloudflare version, which sleeps until then instead of
 * looking every minute. Call it after a pass: what is still in the past then could not be finished yet.
 * `next(cron, timeZone)` gives the next time of a cron line.
 */
export async function due({ poll = 5, next }) {
  const s = settings();
  const at = await one(
    pool,
    `SELECT
    (SELECT now() FROM notify_event WHERE done_at IS NULL LIMIT 1) AS notify_new,
    (SELECT min(next_at) FROM notify_message WHERE status IN ('queued','sending') AND channel = ANY($2)) AS notify,
    (SELECT now() FROM flow_event LIMIT 1) AS flow_event,
    (SELECT min(COALESCE(resume_at, now())) FROM flow_run WHERE status IN ('queued','waiting')) AS flow,
    (SELECT now() + interval '10 minutes' FROM flow_run WHERE status = 'running' LIMIT 1) AS flow_stuck,
    (SELECT min(next_attempt_at) FROM saas_einvoice WHERE status = 'pending') AS einvoice_send,
    (SELECT min(GREATEST(next_attempt_at, ${less('created_at')})) FROM saas_einvoice WHERE status IN ('draft','issuing','processing') AND provider_id IS NOT NULL) AS einvoice_ask,
    -- An ended link holds goods until the gateway has said its last word, so that one is asked soon.
    (SELECT min(CASE WHEN expires_at < now() AND NOT provider = ANY($10) AND created_at > now() - interval '2 hours' THEN now() + make_interval(mins => $1) ELSE ${less('created_at')} END) FROM saas_payment_link WHERE status <> 'closed') AS pay_ask,
    (SELECT min(x) FROM saas_payment_link l, LATERAL (VALUES (l.expires_at + interval '10 minutes'), (l.expires_at + interval '1 day')) v(x) WHERE l.status <> 'closed' AND x > now()) AS pay_end,
    (SELECT min(x) FROM "order" o LEFT JOIN LATERAL (SELECT max(created_at) AS made FROM saas_payment_link l WHERE l.order_id = o.order_id) l ON true, LATERAL (VALUES (GREATEST(o.created_at, l.made) + make_interval(mins => $3))) v(x)
      WHERE o.payment_status = 'pending' AND o.status <> 'canceled' AND o.placed_at IS NULL AND o.payment_method = ANY($4) AND x > now()) AS hold_end,
    (SELECT min(${less('created_at')}) FROM saas_refund WHERE status = 'sending') AS refund,
    (SELECT min(x) FROM saas_subscription u, LATERAL (VALUES (CASE WHEN u.status = 'incomplete' THEN u.created_at + make_interval(days => $5) END), (u.current_period_end - make_interval(days => $6)), (u.current_period_end)) v(x) WHERE u.status <> 'canceled' AND x > now()) AS subscription,
    (SELECT min(x) FROM saas_invoice i, LATERAL (VALUES (i.due_at), (i.due_at + make_interval(days => $7))) v(x) WHERE i.status = 'open' AND x > now()) AS invoice,
    (SELECT min(GREATEST(LEAST(due, CASE WHEN replied_at IS NULL THEN reply_due ELSE due END) - interval '24 hours', reminded_at + interval '23 hours')) FROM vn_request WHERE status IN ('new','working')) AS request,
    (SELECT min(COALESCE(reminded_at + interval '12 hours', now())) FROM vn_incident WHERE reported_at IS NULL AND closed_at IS NULL) AS incident,
    (SELECT min(e.at) + interval '46 seconds' FROM shipment h JOIN LATERAL (SELECT max(at) AS at FROM vn_ship_event x WHERE x.shipment_id = h.shipment_id) e ON true WHERE $8 AND h.carrier = $9 AND h.status IN ('shipped','in_transit')) AS practice_parcel`,
    [
      poll,
      Object.keys(CHANNELS).filter(channelReady),
      s.payHoldMinutes,
      Object.keys(PROVIDERS),
      s.incompleteDays,
      s.renewalLeadDays,
      s.graceDays,
      demoOn,
      DEMO_CARRIER,
      Object.keys(PROVIDERS).filter(k => PROVIDERS[k].slow)
    ]
  );
  const clocks = (await rows(pool, `SELECT definition FROM flow WHERE active AND trigger = 'schedule'`)).map(f =>
    next(cronOf(f.definition.schedule), 'Asia/Ho_Chi_Minh')
  );
  return [...Object.entries(at), ...clocks.map(t => ['flow_schedule', t])]
    .filter(([, t]) => t)
    .map(([name, t]) => ({ name, at: new Date(t) }));
}
