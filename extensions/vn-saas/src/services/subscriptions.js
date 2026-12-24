import { addDays, fail, integer, nextPeriodEnd, one, pool, rows, settings, text, tx, uuid } from '../lib/core.js';

const log = (c, sub, type, now, data = {}) =>
  c.query('INSERT INTO saas_subscription_event (subscription_id, type, data, created_at) VALUES ($1,$2,$3,$4)', [
    sub.subscription_id,
    type,
    data,
    now
  ]);
export const planById = (c, id) => one(c, 'SELECT * FROM saas_plan WHERE plan_id = $1', [id]);
export const planFeatures = (c, id) =>
  rows(c, 'SELECT * FROM saas_plan_feature WHERE plan_id = $1 ORDER BY feature_key', [id]);
export const lockSubscription = (c, organizationId) =>
  one(c, `SELECT * FROM saas_subscription WHERE organization_id = $1 AND status <> 'canceled' FOR UPDATE`, [
    organizationId
  ]);

async function patch(c, sub, change) {
  const keys = Object.keys(change);
  await c.query(
    `UPDATE saas_subscription SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE subscription_id = $1`,
    [sub.subscription_id, ...Object.values(change)]
  );
  Object.assign(sub, change);
}
const voidOpen = (c, sub, kinds) =>
  c.query(`UPDATE saas_invoice SET status = 'void' WHERE subscription_id = $1 AND status = 'open' AND kind = ANY($2)`, [
    sub.subscription_id,
    kinds
  ]);
const nextInvoice = (c, sub) =>
  one(
    c,
    `SELECT * FROM saas_invoice WHERE subscription_id = $1 AND kind = 'period' AND status <> 'void' AND period_start = $2`,
    [sub.subscription_id, sub.current_period_end]
  );

const openUpgrade = (c, sub) =>
  one(c, `SELECT 1 FROM saas_invoice WHERE subscription_id = $1 AND kind = 'upgrade' AND status = 'open' LIMIT 1`, [
    sub.subscription_id
  ]);

/** ---------- Plans ---------- */
export const savePlan = body =>
  tx(async c => {
    const code = text(body.code, 'code', 50);
    if (!/^[a-z0-9-]+$/.test(code)) fail(400, 'INVALID_INPUT', 'code may use a-z, 0-9 and -');
    if (!['month', 'year'].includes(body.interval)) fail(400, 'INVALID_INPUT', 'interval must be month or year');
    if (!['0%', '5%', '8%', '10%', 'KCT', 'KKKNT'].includes(body.vatRate))
      fail(400, 'INVALID_INPUT', 'vatRate must be 0%, 5%, 8%, 10%, KCT or KKKNT');
    if (!Array.isArray(body.features)) fail(400, 'INVALID_INPUT', 'features must be a list');
    const plan = await one(
      c,
      `INSERT INTO saas_plan (code, name, price, billing_interval, trial_days, vat_rate, active) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, price = EXCLUDED.price, trial_days = EXCLUDED.trial_days, vat_rate = EXCLUDED.vat_rate, active = EXCLUDED.active
    WHERE saas_plan.billing_interval = EXCLUDED.billing_interval RETURNING *`,
      [
        code,
        text(body.name, 'name', 200),
        integer(body.price, 'price', 0, 1e12),
        body.interval,
        integer(body.trialDays ?? 0, 'trialDays', 0, 365),
        body.vatRate,
        body.active !== false
      ]
    );
    if (!plan) fail(409, 'INTERVAL_FIXED', 'Create a new plan to use another billing interval');
    await c.query('DELETE FROM saas_plan_feature WHERE plan_id = $1', [plan.plan_id]);
    const seen = new Set();
    for (const f of body.features) {
      const key = text(f?.key, 'feature key', 50);
      if (seen.has(key)) fail(400, 'INVALID_INPUT', `feature ${key} appears twice`);
      seen.add(key);
      if (!['boolean', 'limit', 'metered'].includes(f.type))
        fail(400, 'INVALID_INPUT', `${key}: type must be boolean, limit or metered`);
      const limit =
        f.type === 'boolean' || f.limit === null || f.limit === undefined
          ? null
          : integer(f.limit, `${key}.limit`, 0, 1e12);
      const price = f.overageUnitPrice ?? null;
      if (
        price !== null &&
        (f.type !== 'metered' || limit === null || typeof price !== 'number' || !(price >= 0 && price <= 1e9))
      ) {
        fail(400, 'INVALID_INPUT', `${key}: overageUnitPrice needs a metered feature with a limit`);
      }
      await c.query(
        'INSERT INTO saas_plan_feature (plan_id, feature_key, type, limit_value, overage_unit_price, label) VALUES ($1,$2,$3,$4,$5,$6)',
        [plan.plan_id, key, f.type, limit, price, text(f.label, `${key}.label`, 100, { required: false })]
      );
    }
    return publicPlan(plan, await planFeatures(c, plan.plan_id));
  });
const publicPlan = (p, features) => ({
  code: p.code,
  name: p.name,
  price: Number(p.price),
  interval: p.billing_interval,
  trialDays: p.trial_days,
  vatRate: p.vat_rate,
  active: p.active,
  features: features.map(f => ({
    key: f.feature_key,
    label: f.label,
    type: f.type,
    limit: f.limit_value === null ? null : Number(f.limit_value),
    overageUnitPrice: f.overage_unit_price === null ? null : Number(f.overage_unit_price)
  }))
});
export const listPlans = async () =>
  Promise.all(
    (await rows(pool, 'SELECT * FROM saas_plan WHERE active ORDER BY price')).map(async p =>
      publicPlan(p, await planFeatures(pool, p.plan_id))
    )
  );

/** ---------- Billing documents ---------- */
async function createInvoice(c, sub, plan, { kind, start, end, lines, dueAt, now }) {
  const subtotal = lines.reduce((sum, l) => sum + l.amount, 0);
  const vat = Math.round((subtotal * (parseInt(plan.vat_rate, 10) || 0)) / 100);
  const total = subtotal + vat;
  const invoice = await one(
    c,
    `INSERT INTO saas_invoice (organization_id, subscription_id, kind, status, target_plan_id, period_start, period_end, lines,
      subtotal, vat_rate, vat_amount, total, due_at, paid_at, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING *`,
    [
      sub.organization_id,
      sub.subscription_id,
      kind,
      total ? 'open' : 'paid',
      plan.plan_id,
      start,
      end,
      JSON.stringify(lines),
      subtotal,
      plan.vat_rate,
      vat,
      total,
      dueAt,
      total ? null : now,
      now
    ]
  );
  await log(c, sub, 'invoice_created', now, { invoice: invoice.uuid, kind, total });
  return invoice;
}
const planLine = (plan, price) => ({
  description: `${plan.name} (${plan.billing_interval === 'year' ? '1 năm' : '1 tháng'})`,
  quantity: 1,
  unitPrice: price,
  amount: price
});

async function billOverage(c, sub, now) {
  if (sub.status === 'trialing') return;
  const plan = await planById(c, sub.plan_id);
  const lines = (
    await rows(
      c,
      `SELECT f.feature_key, f.limit_value, f.overage_unit_price, u.quantity FROM saas_plan_feature f
    JOIN saas_usage_total u ON u.feature_key = f.feature_key AND u.subscription_id = $1 AND u.period_start = $2
    WHERE f.plan_id = $3 AND f.overage_unit_price IS NOT NULL AND u.quantity > f.limit_value`,
      [sub.subscription_id, sub.current_period_start, sub.plan_id]
    )
  )
    .map(r => {
      const quantity = Number(r.quantity) - Number(r.limit_value);
      const unitPrice = Number(r.overage_unit_price);
      return {
        description: `Vượt mức ${r.feature_key}: ${quantity} đơn vị`,
        quantity,
        unitPrice,
        amount: Math.round(quantity * unitPrice)
      };
    })
    .filter(l => l.amount > 0);
  if (lines.length) {
    await createInvoice(c, sub, plan, {
      kind: 'usage',
      start: sub.current_period_start,
      end: sub.current_period_end,
      lines,
      dueAt: addDays(now, settings().usageDueDays),
      now
    });
  }
}

async function end(c, sub, reason, now) {
  if (sub.status !== 'incomplete') await billOverage(c, sub, now);
  await voidOpen(c, sub, ['period', 'upgrade']);
  await patch(c, sub, { status: 'canceled', ended_at: now, end_reason: reason });
  await log(c, sub, 'canceled', now, { reason });
}

/** ---------- The state machine ----------
 * Bring one locked subscription up to `now`. Safe to run any number of times: the cron job,
 * a payment and a usage call all use it, so nothing depends on the cron job being on time.
 */
export async function advance(c, sub, now) {
  const s = settings();
  while (sub.status !== 'canceled') {
    if (sub.status === 'incomplete') {
      if (now >= addDays(sub.created_at, s.incompleteDays)) await end(c, sub, 'first_payment_missing', now);
      return sub;
    }
    const { due } = await one(
      c,
      `SELECT min(due_at) due FROM saas_invoice WHERE subscription_id = $1 AND status = 'open' AND kind <> 'upgrade' AND due_at <= $2`,
      [sub.subscription_id, now]
    );
    if (due && now >= addDays(due, s.graceDays)) {
      await end(c, sub, 'non_payment', now);
      return sub;
    }
    const target = due ? 'past_due' : sub.status === 'past_due' ? 'active' : sub.status;
    if (target !== sub.status) {
      await patch(c, sub, { status: target });
      await log(c, sub, target, now);
    }

    if (
      !sub.cancel_at_period_end &&
      now >= addDays(sub.current_period_end, -s.renewalLeadDays) &&
      !(await nextInvoice(c, sub)) &&
      // While an upgrade waits for its money the next price is not known. At the end of the period the upgrade is dropped.
      (now >= sub.current_period_end || !(await openUpgrade(c, sub)))
    ) {
      const plan = await planById(c, sub.pending_plan_id ?? sub.plan_id);
      const price = sub.pending_plan_id ? Number(plan.price) : Number(sub.price);
      const start = sub.current_period_end;
      const anchor = sub.pending_plan_id ? start : sub.anchor_at;
      await createInvoice(c, sub, plan, {
        kind: 'period',
        start,
        end: nextPeriodEnd(anchor, start, plan.billing_interval),
        lines: [planLine(plan, price)],
        dueAt: new Date(Math.max(+start, +now)),
        now
      });
    }
    if (now < sub.current_period_end) return sub;

    await billOverage(c, sub, now);
    if (sub.cancel_at_period_end) {
      await end2(c, sub, now);
      return sub;
    }
    await voidOpen(c, sub, ['upgrade']);
    const invoice = await nextInvoice(c, sub);
    const change = {
      status: 'active',
      current_period_start: invoice.period_start,
      current_period_end: invoice.period_end,
      pending_plan_id: null
    };
    if (sub.pending_plan_id) {
      Object.assign(change, {
        plan_id: sub.pending_plan_id,
        price: (await planById(c, sub.pending_plan_id)).price,
        anchor_at: invoice.period_start
      });
    }
    await patch(c, sub, change);
    await log(c, sub, 'period_started', now, { start: change.current_period_start, end: change.current_period_end });
  }
  return sub;
}
// Overage was billed just above, so only close the subscription here.
async function end2(c, sub, now) {
  await voidOpen(c, sub, ['period', 'upgrade']);
  await patch(c, sub, { status: 'canceled', ended_at: sub.current_period_end, end_reason: 'requested' });
  await log(c, sub, 'canceled', now, { reason: 'requested' });
}

/** What a paid billing document changes. Called with the subscription locked. */
export async function applyPaidInvoice(c, sub, invoice, now) {
  if (sub.status === 'incomplete' && invoice.kind === 'period') {
    const plan = await planById(c, sub.plan_id);
    const periodEnd = nextPeriodEnd(now, now, plan.billing_interval);
    await c.query('UPDATE saas_invoice SET period_start = $2, period_end = $3 WHERE invoice_id = $1', [
      invoice.invoice_id,
      now,
      periodEnd
    ]);
    await patch(c, sub, { status: 'active', anchor_at: now, current_period_start: now, current_period_end: periodEnd });
    await log(c, sub, 'activated', now);
  }
  if (sub.status === 'trialing' && invoice.kind === 'period' && +invoice.period_start === +sub.current_period_end) {
    // Paid during the trial: the plan is active from now on, and the days left of the trial are kept on top of the period.
    await c.query('UPDATE saas_invoice SET period_start = $2 WHERE invoice_id = $1', [invoice.invoice_id, now]);
    await patch(c, sub, {
      status: 'active',
      anchor_at: invoice.period_start,
      current_period_start: now,
      current_period_end: invoice.period_end
    });
    await log(c, sub, 'activated', now);
  }
  if (invoice.kind === 'upgrade') {
    const plan = await planById(c, invoice.target_plan_id);
    await voidOpen(c, sub, ['period']);
    await patch(c, sub, { plan_id: plan.plan_id, price: plan.price, pending_plan_id: null });
    await log(c, sub, 'plan_changed', now, { plan: plan.code });
  }
  await advance(c, sub, now);
}

/** ---------- Customer actions ---------- */
const change =
  work =>
  (organizationId, ...args) =>
    tx(async c => {
      const now = args.at(-1) instanceof Date ? args.pop() : new Date();
      await c.query('SELECT 1 FROM saas_organization WHERE organization_id = $1 FOR UPDATE', [organizationId]);
      const sub = await lockSubscription(c, organizationId);
      if (sub) await advance(c, sub, now);
      await work(c, { organizationId, sub: sub?.status === 'canceled' ? null : sub, now }, ...args);
      return summary(c, organizationId);
    });
const planByCode = async (c, code) =>
  (await one(c, 'SELECT * FROM saas_plan WHERE code = $1 AND active', [text(code, 'plan', 50)])) ??
  fail(404, 'PLAN_NOT_FOUND');
const requireSub = sub => sub ?? fail(409, 'NO_SUBSCRIPTION');
async function requireNextUnpaid(c, sub) {
  const next = await nextInvoice(c, sub);
  if (next?.status === 'paid' && Number(next.total) > 0)
    fail(409, 'NEXT_PERIOD_PAID', 'The next period is already paid. Contact support.');
}

export const subscribe = change(async (c, { organizationId, sub, now }, code) => {
  if (sub) fail(409, 'ALREADY_SUBSCRIBED');
  if (
    await one(c, `SELECT 1 FROM saas_invoice WHERE organization_id = $1 AND status = 'open' LIMIT 1`, [organizationId])
  )
    fail(402, 'OUTSTANDING_INVOICE');
  const plan = await planByCode(c, code);
  const trial =
    plan.trial_days > 0 &&
    (await one(
      c,
      'UPDATE saas_organization SET trial_used_at = $2 WHERE organization_id = $1 AND trial_used_at IS NULL RETURNING 1',
      [organizationId, now]
    ));
  const periodEnd = trial ? addDays(now, plan.trial_days) : nextPeriodEnd(now, now, plan.billing_interval);
  const created = await one(
    c,
    `INSERT INTO saas_subscription (organization_id, plan_id, price, status, anchor_at, current_period_start, current_period_end, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$6) RETURNING *`,
    [
      organizationId,
      plan.plan_id,
      plan.price,
      trial ? 'trialing' : 'incomplete',
      trial ? periodEnd : now,
      now,
      periodEnd
    ]
  );
  await log(c, created, trial ? 'trial_started' : 'created', now, { plan: plan.code });
  if (!trial) {
    const invoice = await createInvoice(c, created, plan, {
      kind: 'period',
      start: now,
      end: periodEnd,
      lines: [planLine(plan, Number(plan.price))],
      dueAt: addDays(now, settings().incompleteDays),
      now
    });
    if (invoice.status === 'paid') await applyPaidInvoice(c, created, invoice, now);
  } else await advance(c, created, now);
});

export const changePlan = change(async (c, { sub, now }, code) => {
  requireSub(sub);
  if (!['trialing', 'active'].includes(sub.status)) fail(409, 'PAY_FIRST', 'Pay the open invoice before changing plan');
  if (sub.cancel_at_period_end) fail(409, 'CANCELLATION_PENDING', 'Resume the subscription first');
  const plan = await planByCode(c, code);
  await requireNextUnpaid(c, sub);
  await voidOpen(c, sub, ['period', 'upgrade']);
  // A renewal that was free is recorded as paid; it must also be replaced by one for the new plan.
  await c.query(
    `UPDATE saas_invoice SET status = 'void' WHERE subscription_id = $1 AND kind = 'period' AND status = 'paid' AND total = 0 AND period_start = $2`,
    [sub.subscription_id, sub.current_period_end]
  );
  const old = await planById(c, sub.plan_id);
  if (plan.plan_id === sub.plan_id) {
    await patch(c, sub, { pending_plan_id: null });
  } else if (sub.status === 'trialing') {
    await patch(c, sub, { plan_id: plan.plan_id, price: plan.price, pending_plan_id: null });
    await log(c, sub, 'plan_changed', now, { plan: plan.code });
  } else if (plan.billing_interval === old.billing_interval && Number(plan.price) > Number(sub.price)) {
    // Upgrade: pay the difference for the days left, then the new plan starts at once.
    const left = (sub.current_period_end - now) / (sub.current_period_end - sub.current_period_start);
    const amount = Math.round((Number(plan.price) - Number(sub.price)) * left);
    await patch(c, sub, { pending_plan_id: null });
    const invoice = await createInvoice(c, sub, plan, {
      kind: 'upgrade',
      start: now,
      end: sub.current_period_end,
      dueAt: sub.current_period_end,
      now,
      lines: [
        {
          description: `Nâng cấp ${old.name} lên ${plan.name}, phần còn lại của kỳ`,
          quantity: 1,
          unitPrice: amount,
          amount
        }
      ]
    });
    if (invoice.status === 'paid') {
      await applyPaidInvoice(c, sub, invoice, now);
      return;
    }
  } else {
    await patch(c, sub, { pending_plan_id: plan.plan_id });
    await log(c, sub, 'plan_change_scheduled', now, { plan: plan.code });
  }
  await advance(c, sub, now);
});

export const cancelSubscription = change(async (c, { sub, now }) => {
  requireSub(sub);
  if (['incomplete', 'past_due'].includes(sub.status)) {
    await end(c, sub, 'requested', now);
    return;
  }
  await requireNextUnpaid(c, sub);
  await voidOpen(c, sub, ['period', 'upgrade']);
  await patch(c, sub, { cancel_at_period_end: true, pending_plan_id: null });
  await log(c, sub, 'cancel_scheduled', now);
});
export const resumeSubscription = change(async (c, { sub, now }) => {
  requireSub(sub);
  await patch(c, sub, { cancel_at_period_end: false });
  await log(c, sub, 'resumed', now);
  await advance(c, sub, now);
});

/** Pay during the trial instead of waiting for its end: writes the first invoice now. Asking twice gives the same invoice. */
export const payEarly = change(async (c, { sub, now }) => {
  requireSub(sub);
  if (sub.status !== 'trialing') fail(409, 'NOT_IN_TRIAL', 'The trial is already over');
  if (sub.cancel_at_period_end) fail(409, 'CANCELLATION_PENDING', 'Resume the subscription first');
  if (await nextInvoice(c, sub)) return;
  const plan = await planById(c, sub.plan_id),
    start = sub.current_period_end;
  if (!Number(sub.price)) fail(409, 'NOTHING_TO_PAY', 'This plan is free');
  await createInvoice(c, sub, plan, {
    kind: 'period',
    start,
    end: nextPeriodEnd(start, start, plan.billing_interval),
    lines: [planLine(plan, Number(sub.price))],
    dueAt: start,
    now
  });
});

export const publicInvoice = i => ({
  id: i.uuid,
  kind: i.kind,
  status: i.status,
  periodStart: i.period_start,
  periodEnd: i.period_end,
  lines: i.lines,
  subtotal: Number(i.subtotal),
  vatRate: i.vat_rate,
  vatAmount: Number(i.vat_amount),
  total: Number(i.total),
  dueAt: i.due_at,
  paidAt: i.paid_at
});
export async function summary(c, organizationId) {
  const sub = await one(
    c,
    `SELECT s.*, p.code, p.name, n.code AS pending, n.name AS pending_name FROM saas_subscription s JOIN saas_plan p USING (plan_id)
    LEFT JOIN saas_plan n ON n.plan_id = s.pending_plan_id WHERE organization_id = $1 ORDER BY subscription_id DESC LIMIT 1`,
    [organizationId]
  );
  const open = await rows(
    c,
    `SELECT * FROM saas_invoice WHERE organization_id = $1 AND status = 'open' ORDER BY invoice_id`,
    [organizationId]
  );
  return {
    subscription: sub && {
      status: sub.status,
      plan: sub.code,
      planName: sub.name,
      price: Number(sub.price),
      periodStart: sub.current_period_start,
      periodEnd: sub.current_period_end,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      pendingPlan: sub.pending,
      pendingPlanName: sub.pending_name,
      endedAt: sub.ended_at,
      endReason: sub.end_reason
    },
    openInvoices: open.map(publicInvoice)
  };
}
export const listInvoices = async organizationId =>
  (
    await rows(pool, 'SELECT * FROM saas_invoice WHERE organization_id = $1 ORDER BY invoice_id DESC LIMIT 200', [
      organizationId
    ])
  ).map(publicInvoice);

/** Cron: one transaction per subscription, so one bad row cannot stop the rest. */
export async function advanceAll(now = new Date(), onError = () => {}) {
  for (const { organization_id: id } of await rows(
    pool,
    `SELECT organization_id FROM saas_subscription WHERE status <> 'canceled' ORDER BY subscription_id`
  )) {
    try {
      await tx(async c => {
        const sub = await lockSubscription(c, id);
        if (sub) await advance(c, sub, now);
      });
    } catch (e) {
      onError(e);
    }
  }
}

/** ---------- Admin lists ---------- */
export const adminPlans = async () =>
  Promise.all(
    (
      await rows(
        pool,
        `SELECT p.*, (SELECT count(*)::int FROM saas_subscription s WHERE s.plan_id = p.plan_id AND s.status <> 'canceled') AS subscribers
  FROM saas_plan p ORDER BY p.active DESC, p.price, p.plan_id`
      )
    ).map(async p => ({ ...publicPlan(p, await planFeatures(pool, p.plan_id)), subscribers: p.subscribers }))
  );
export const adminSubscriptions = () =>
  rows(
    pool,
    `SELECT o.uuid AS id, o.name, o.legal_name AS "legalName", o.tax_code AS "taxCode",
    (SELECT cu.email FROM saas_organization_member m JOIN customer cu USING (customer_id) WHERE m.organization_id = o.organization_id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1) AS owner,
    (SELECT count(*)::int FROM saas_organization_member m WHERE m.organization_id = o.organization_id) AS members,
    s.status, p.name AS plan, s.current_period_end AS "periodEnd", s.cancel_at_period_end AS "cancelAtPeriodEnd",
    (SELECT coalesce(sum(total), 0)::float8 FROM saas_invoice i WHERE i.organization_id = o.organization_id AND i.status = 'open') AS owed
  FROM saas_organization o LEFT JOIN LATERAL (SELECT * FROM saas_subscription x WHERE x.organization_id = o.organization_id ORDER BY subscription_id DESC LIMIT 1) s ON TRUE
  LEFT JOIN saas_plan p ON p.plan_id = s.plan_id ORDER BY o.organization_id DESC LIMIT 500`
  );
export const adminInvoices = async () =>
  (
    await rows(
      pool,
      `SELECT i.*, o.name AS organization FROM saas_invoice i JOIN saas_organization o USING (organization_id)
  ORDER BY (i.status = 'open') DESC, i.invoice_id DESC LIMIT 500`
    )
  ).map(i => ({ ...publicInvoice(i), organization: i.organization }));
export async function adminCancel(organizationUuid) {
  const org = await one(pool, 'SELECT organization_id FROM saas_organization WHERE uuid = $1', [
    uuid(organizationUuid)
  ]);
  if (!org) fail(404, 'NOT_FOUND');
  return tx(async c => {
    const sub = await lockSubscription(c, org.organization_id);
    if (!sub) fail(409, 'NO_SUBSCRIPTION');
    await end(c, sub, 'admin', new Date());
  });
}
