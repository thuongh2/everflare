import { fail, integer, one, rows, text, tx } from '../lib/core.js';
import { advance, lockSubscription, planById, planFeatures } from './subscriptions.js';

const ACCESS = ['trialing', 'active', 'past_due'];
const num = v => (v === null ? null : Number(v));

/** What the organization may use right now. past_due keeps access until the grace period ends. */
export async function getAccess(c, organizationId, sub) {
  const s =
    sub ??
    (await one(c, `SELECT * FROM saas_subscription WHERE organization_id = $1 AND status <> 'canceled'`, [
      organizationId
    ]));
  if (!s || !ACCESS.includes(s.status)) return { access: false, status: s?.status ?? 'none', plan: null, features: {} };
  const used = Object.fromEntries(
    (
      await rows(
        c,
        'SELECT feature_key, quantity FROM saas_usage_total WHERE subscription_id = $1 AND period_start = $2',
        [s.subscription_id, s.current_period_start]
      )
    ).map(r => [r.feature_key, Number(r.quantity)])
  );
  const { n: members } = await one(c, 'SELECT count(*) n FROM saas_organization_member WHERE organization_id = $1', [
    organizationId
  ]);
  const features = {};
  for (const f of await planFeatures(c, s.plan_id)) {
    const limit = num(f.limit_value);
    const out = { type: f.type, label: f.label };
    if (f.type !== 'boolean') out.limit = limit;
    if (f.type === 'metered') out.used = used[f.feature_key] ?? 0;
    if (f.feature_key === 'seats') out.used = Number(members);
    if ('used' in out) out.remaining = limit === null ? null : Math.max(0, limit - out.used);
    // During a trial nobody has agreed to pay for overage, so usage stops at the limit.
    if (f.type === 'metered') out.overageUnitPrice = s.status === 'trialing' ? null : num(f.overage_unit_price);
    features[f.feature_key] = out;
  }
  return {
    access: true,
    status: s.status,
    plan: (await planById(c, s.plan_id)).code,
    periodEnd: s.current_period_end,
    features
  };
}

const current = async (c, organizationId, now) => {
  const sub = await lockSubscription(c, organizationId);
  return sub && advance(c, sub, now);
};
export const entitlements = (organizationId, now = new Date()) =>
  tx(async c => {
    const sub = await current(c, organizationId, now);
    return getAccess(c, organizationId, sub);
  });

/** Count usage once per idempotency key, and refuse it when the limit is reached. */
export async function recordUsage(organizationId, body, now = new Date()) {
  const feature = text(body.feature, 'feature', 50);
  const quantity = integer(body.quantity, 'quantity', 1, 1e9);
  const key = text(body.idempotencyKey, 'idempotencyKey', 100);
  const result = await tx(async c => {
    const sub = await current(c, organizationId, now);
    const state = await getAccess(c, organizationId, sub);
    const f = state.features[feature];
    const old = await one(
      c,
      'SELECT feature_key, quantity FROM saas_usage_event WHERE organization_id = $1 AND idempotency_key = $2',
      [organizationId, key]
    );
    if (old) {
      if (old.feature_key !== feature || Number(old.quantity) !== quantity) fail(409, 'IDEMPOTENCY_KEY_REUSED');
      return { recorded: false, duplicate: true, used: f?.used ?? null, remaining: f?.remaining ?? null };
    }
    // Returned, not thrown: a throw would roll back the renewal work that advance() just did.
    if (!state.access) return { error: [402, 'NO_ACTIVE_SUBSCRIPTION'] };
    if (f?.type !== 'metered') return { error: [403, 'FEATURE_NOT_IN_PLAN'] };
    const used = f.used + quantity;
    if (f.limit !== null && used > f.limit && f.overageUnitPrice === null) return { error: [402, 'QUOTA_EXCEEDED'] };
    await c.query(
      `INSERT INTO saas_usage_event (organization_id, subscription_id, feature_key, quantity, idempotency_key, period_start, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [organizationId, sub.subscription_id, feature, quantity, key, sub.current_period_start, now]
    );
    await c.query(
      `INSERT INTO saas_usage_total VALUES ($1,$2,$3,$4)
      ON CONFLICT (subscription_id, feature_key, period_start) DO UPDATE SET quantity = saas_usage_total.quantity + EXCLUDED.quantity`,
      [sub.subscription_id, feature, sub.current_period_start, quantity]
    );
    return {
      recorded: true,
      duplicate: false,
      used,
      remaining: f.limit === null ? null : Math.max(0, f.limit - used),
      overage: f.limit === null ? 0 : Math.max(0, used - f.limit)
    };
  });
  return result.error ? fail(...result.error) : result;
}
