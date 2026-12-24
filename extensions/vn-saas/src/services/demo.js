import { randomInt } from 'node:crypto';
import { registerCarrier } from '@evershop/evershop/oms/services';
import { fail, one, pool, rows, text } from '../lib/core.js';

/** A practice store: a pretend payment gateway and a pretend carrier. Only with VN_DEMO=true, never on a real store. */
export const demoOn = process.env.VN_DEMO === 'true';
export const DEMO_CARRIER = 'giao_thu';

export const demoGateway = {
  code: 'demo',
  name: 'Cổng thử',
  keys: [],
  min: 1,
  refunds: true,
  create: async (link, { back }) => {
    await pool.query(`INSERT INTO vn_demo_pay (ref, state) VALUES ($1,'open') ON CONFLICT DO NOTHING`, [link.ref]);
    return { id: link.ref, url: `${new URL(back).origin}/cong-thu/${link.ref}` };
  },
  query: async link => {
    const d = await one(pool, 'SELECT * FROM vn_demo_pay WHERE ref = $1', [link.ref]);
    return {
      state: d?.state === 'paid' ? 'paid' : d?.state === 'failed' ? 'failed' : 'open',
      final: true,
      message: d?.state === 'failed' ? 'Khách hủy thanh toán ở cổng thử' : null,
      payments: d?.state === 'paid' ? [{ reference: `THU${link.ref}`, amount: Number(link.amount), at: d.at }] : []
    };
  },
  read: () => fail(400, 'BAD_SIGNATURE'),
  refund: async ({ ref }) => ({ state: 'done', id: ref }),
  refundState: async () => ({ state: 'done' }),
  test: async () => {}
};
const linkOf = async ref =>
  (demoOn &&
    (await one(
      pool,
      `SELECT l.*, o.uuid AS order_uuid, o.order_number FROM saas_payment_link l LEFT JOIN "order" o USING (order_id) WHERE l.provider = 'demo' AND l.ref = $1`,
      [text(ref, 'ref', 60)]
    ))) ||
  fail(404, 'NOT_FOUND');
export async function demoBill(ref) {
  const l = await linkOf(ref);
  return { amount: Number(l.amount), number: l.order_number, open: l.status !== 'closed' };
}
/** The buttons on the practice page. The result travels the same way as from a real gateway: the store asks and settles. */
export async function demoAnswer(ref, body) {
  const l = await linkOf(ref);
  if (l.status === 'closed') fail(409, 'ORDER_NOT_WAITING');
  await pool.query(`UPDATE vn_demo_pay SET state = $2, at = now() WHERE ref = $1 AND state = 'open'`, [
    ref,
    body.paid === true ? 'paid' : 'failed'
  ]);
  const { check } = await import('./pay/links.js');
  await check(l);
  return { url: l.order_uuid ? `/payment/${l.order_uuid}?back=1` : '/account/organization' };
}

export function registerDemo() {
  if (demoOn)
    registerCarrier({
      code: DEMO_CARRIER,
      name: 'Giao hàng thử',
      description: 'Đơn vị vận chuyển mô phỏng, tự chạy từng chặng',
      createLabel: async () => ({ trackingNumber: `THU${Date.now().toString(36).toUpperCase()}${randomInt(10, 99)}` })
    });
}
/** Cron on a practice store: parcels move by themselves about once a minute. */
export async function driveParcels(move) {
  if (!demoOn) return;
  const list = await rows(
    pool,
    `SELECT h.uuid, h.status FROM shipment h JOIN LATERAL (SELECT max(at) at FROM vn_ship_event e WHERE e.shipment_id = h.shipment_id) e ON true WHERE h.carrier = $1 AND h.status IN ('shipped','in_transit') AND e.at < now() - interval '45 seconds' LIMIT 50`,
    [DEMO_CARRIER]
  );
  for (const h of list)
    await move(
      h.uuid,
      h.status === 'shipped' ? 'in_transit' : 'out_for_delivery',
      h.status === 'shipped' ? 'Kho trung chuyển' : 'Bưu tá đã nhận kiện',
      'Giao hàng thử'
    );
}
