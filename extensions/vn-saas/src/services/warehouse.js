import {
  addOrderActivityLog,
  cancelOrder,
  createShipment,
  getAllCarriers,
  updateShipmentStatus
} from '@evershop/evershop/oms/services';
import { resolveRegionName } from '@evershop/evershop/lib/address';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { getSettingSync } from '@evershop/evershop/setting/services';
import { fail, integer, one, pool, rows, text, tx, uuid } from '../lib/core.js';
import { confirmOrder } from './pay/orders.js';

/** Order of work. An order moves one step at a time; only `back` goes the other way. */
export const STEPS = {
  confirm: 'Chờ xác nhận',
  pick: 'Chờ lấy hàng',
  pack: 'Chờ đóng gói',
  ready: 'Chờ bàn giao',
  sent: 'Đang giao',
  done: 'Đã giao',
  returned: 'Hoàn về kho',
  canceled: 'Đã hủy'
};
export const PARCEL = {
  shipped: 'Đã bàn giao cho đơn vị vận chuyển',
  in_transit: 'Đang vận chuyển',
  out_for_delivery: 'Đang giao tới khách',
  attempt_fail: 'Giao không thành công',
  delivered: 'Giao thành công',
  returned: 'Đã hoàn về kho',
  canceled: 'Đã hủy vận đơn'
};
const NEXT = {
  shipped: ['in_transit', 'out_for_delivery', 'delivered'],
  in_transit: ['out_for_delivery', 'delivered'],
  out_for_delivery: ['delivered', 'attempt_fail'],
  attempt_fail: ['out_for_delivery', 'returned'],
  returned: ['returned'] // again, when putting the goods back failed; `giveBack` lets it through only then
};
const WHY = {
  receive: 'Nhập hàng',
  count: 'Kiểm kho',
  sale: 'Bán hàng',
  cancel: 'Hủy đơn',
  return: 'Hàng hoàn',
  other: 'Sửa ở trang sản phẩm'
};

const VARIANT = `(SELECT string_agg(x.option_text, ', ' ORDER BY x.attribute_id) FROM product_attribute_value_index x JOIN variant_group g ON g.variant_group_id = p.variant_group_id
  WHERE x.product_id = p.product_id AND x.attribute_id IN (g.attribute_one, g.attribute_two, g.attribute_three, g.attribute_four, g.attribute_five))`;
/** Why the next stock changes on this connection happen. Ends with the transaction. */
export const because = (c, kind, note, by) =>
  c.query(`SELECT set_config('vn.stock', $1, true)`, [JSON.stringify({ kind, note, by })]);

const load = async (id, c = pool, lock = '') =>
  (await one(c, `SELECT o.*, f.step FROM "order" o JOIN vn_fulfilment f USING (order_id) WHERE o.uuid = $1 ${lock}`, [
    uuid(id)
  ])) ?? fail(404, 'NOT_FOUND');
/** The address as written on a parcel: the province by name, not by code. */
const place = async o => {
  const area =
    o.area && ((await resolveRegionName(o.country, 'administrative_area', o.area, 'vi').catch(() => null)) || o.area);
  return [o.address, area].filter(Boolean).join(', ');
};
const waitingMoney = o => ['pending', 'bank_transfer_pending'].includes(o.payment_status);

/** ---------- Lists ---------- */
export async function board(step = 'confirm') {
  if (!Object.hasOwn(STEPS, step)) fail(400, 'INVALID_INPUT', 'step is not valid');
  const counts = Object.fromEntries(
    (
      await rows(
        pool,
        `SELECT step, count(*)::int n FROM vn_fulfilment WHERE step NOT IN ('done','returned','canceled') OR updated_at > now() - interval '30 days' GROUP BY step`
      )
    ).map(r => [r.step, r.n])
  );
  counts.cod = (
    await one(
      pool,
      `SELECT count(*)::int n FROM "order" WHERE payment_status = 'cod_pending' AND shipment_status = 'delivered'`
    )
  ).n;
  const orders = await rows(
    pool,
    `SELECT o.uuid AS id, o.order_number AS "number", o.grand_total::float8 AS total, o.payment_method AS method, o.payment_method_name AS "methodName", o.payment_status AS payment, o.shipping_note AS note, o.placed_at AS at,
      f.step, f.calls, f.note AS remark, f.confirmed_by AS "confirmedBy", f.packed_by AS "packedBy", a.recipient AS name, a.telephone AS phone, concat_ws(', ', nullif(trim(a.address_line_1), ''), nullif(trim(a.address_line_2), ''), nullif(trim(a.dependent_locality), ''), nullif(trim(a.locality), '')) AS address, a.administrative_area AS area, a.country,
      (SELECT count(*)::int FROM "order" x WHERE x.customer_email = o.customer_email AND x.status = 'canceled') AS canceled_before,
      (SELECT json_agg(json_build_object('id', i.order_item_id, 'sku', i.product_sku, 'name', i.product_name, 'qty', i.qty, 'image', i.thumbnail, 'variant', ${VARIANT.replaceAll('p.', 'pr.')}, 'place', s.place) ORDER BY s.place NULLS LAST, i.order_item_id)
        FROM order_item i LEFT JOIN product pr ON pr.product_id = i.product_id LEFT JOIN vn_shelf s ON s.product_id = i.product_id WHERE i.order_item_order_id = o.order_id) AS items,
      (SELECT json_build_object('id', h.uuid, 'carrier', h.carrier, 'code', h.tracking_number, 'status', h.status) FROM shipment h WHERE h.shipment_order_id = o.order_id ORDER BY h.shipment_id DESC LIMIT 1) AS parcel
    FROM vn_fulfilment f JOIN "order" o USING (order_id) LEFT JOIN order_address a ON a.order_address_id = o.shipping_address_id
    WHERE f.step = $1 ORDER BY ${['done', 'returned', 'canceled', 'sent'].includes(step) ? 'f.updated_at DESC' : 'o.placed_at'} LIMIT 200`,
    [step]
  );
  for (const o of orders) {
    o.address = await place(o);
    delete o.area;
    delete o.country;
  }
  const carriers = getAllCarriers().map(c => ({
    code: c.code,
    name: c.code === 'custom' ? 'Đơn vị khác, nhập mã tay' : c.name,
    auto: Boolean(c.createLabel)
  }));
  return {
    counts,
    carriers,
    steps: STEPS,
    orders: orders.map(o => ({
      ...o,
      unpaid: waitingMoney({ payment_status: o.payment }),
      cod: o.payment === 'cod_pending',
      parcel: o.parcel && {
        ...o.parcel,
        carrier: carriers.find(c => c.code === o.parcel.carrier)?.name ?? o.parcel.carrier,
        label: PARCEL[o.parcel.status] ?? o.parcel.status,
        next: (((o.parcel.status !== 'returned' || o.step === 'sent') && NEXT[o.parcel.status]) || []).map(s => [
          s,
          PARCEL[s]
        ])
      }
    }))
  };
}
/** One walk through the shelves for all orders waiting to be picked. */
export const pickList = () =>
  rows(
    pool,
    `SELECT i.product_sku AS id, max(i.product_name) AS name, max(${VARIANT.replaceAll('p.', 'pr.')}) AS variant, max(s.place) AS place, sum(i.qty)::int AS qty, string_agg(DISTINCT '#' || o.order_number, ', ') AS orders
  FROM vn_fulfilment f JOIN "order" o USING (order_id) JOIN order_item i ON i.order_item_order_id = o.order_id LEFT JOIN product pr ON pr.product_id = i.product_id LEFT JOIN vn_shelf s ON s.product_id = i.product_id
  WHERE f.step = 'pick' GROUP BY i.product_sku ORDER BY max(s.place) NULLS LAST, i.product_sku`
  );

/** ---------- One step forward ---------- */
const FORWARD = {
  confirm: ['pick', 'confirmed', 'đã xác nhận đơn'],
  pick: ['pack', 'picked', 'đã lấy đủ hàng'],
  pack: ['ready', 'packed', 'đã đóng gói']
};
export async function forward(id, from, by) {
  const [to, stamp, said] = FORWARD[from] ?? fail(400, 'INVALID_INPUT', 'step is not valid');
  const o = await tx(async c => {
    const found = await load(id, c, 'FOR UPDATE OF f');
    if (found.step !== from) fail(409, 'STEP_CHANGED');
    if (waitingMoney(found)) fail(409, 'ORDER_NOT_PAID_YET');
    await c.query(
      `UPDATE vn_fulfilment SET step = $2, ${stamp}_by = $3, ${stamp}_at = now(), updated_at = now() WHERE order_id = $1`,
      [found.order_id, to, by]
    );
    return found;
  });
  // EverShop's log releases the connection it is given, so it runs after the transaction.
  await addOrderActivityLog(o.order_id, `${by} ${said}`, false, pool);
}
export async function act(id, body, by) {
  const o = await load(id);
  if (body.do === 'next') return forward(id, body.step, by);
  if (body.do === 'called') {
    const note = text(body.note, 'note', 300);
    const r = await one(
      pool,
      `UPDATE vn_fulfilment SET calls = calls + 1, note = $2, updated_at = now() WHERE order_id = $1 AND step = 'confirm' RETURNING calls`,
      [o.order_id, note]
    );
    if (!r) fail(409, 'STEP_CHANGED');
    return addOrderActivityLog(o.order_id, `${by} gọi khách lần ${r.calls}: ${note}`, false, pool);
  }
  if (body.do === 'back') {
    const r = await one(
      pool,
      `UPDATE vn_fulfilment SET step = CASE step WHEN 'ready' THEN 'pack' WHEN 'pack' THEN 'pick' END, updated_at = now() WHERE order_id = $1 AND step IN ('pack','ready') RETURNING step`,
      [o.order_id]
    );
    return r
      ? addOrderActivityLog(o.order_id, `${by} chuyển lại bước ${STEPS[r.step]}`, false, pool)
      : fail(409, 'STEP_CHANGED');
  }
  if (body.do === 'cancel') {
    if (!['confirm', 'pick', 'pack', 'ready'].includes(o.step)) fail(409, 'STEP_CHANGED');
    const reason = text(body.reason, 'reason', 200);
    try {
      return await cancelOrder(o.uuid, `${by}: ${reason}`);
    } catch (e) {
      return fail(409, 'CANNOT_CANCEL', e.message);
    }
  }
  if (body.do === 'send') {
    if (o.step !== 'ready') fail(409, 'STEP_CHANGED');
    const carrier =
      getAllCarriers().find(c => c.code === body.carrier) ?? fail(400, 'INVALID_INPUT', 'carrier is not valid');
    const code = text(body.code, 'code', 60, { required: !carrier.createLabel });
    const items = await rows(
      pool,
      'SELECT order_item_id, qty FROM order_item WHERE order_item_order_id = $1 AND NOT COALESCE(no_shipping_required, false)',
      [o.order_id]
    );
    try {
      await createShipment(o.uuid, {
        carrier: carrier.code,
        items: items.map(i => ({ order_item_id: i.order_item_id, qty: Number(i.qty) })),
        ...(code ? { tracking_number: code } : {})
      });
    } catch (e) {
      fail(409, 'CANNOT_SHIP', e.message);
    }
    return null;
  }
  return fail(400, 'INVALID_INPUT', 'do is not valid');
}

/** ---------- On the road ---------- */
/** The carrier's news, typed by staff or sent by the practice carrier. A return puts the goods back and ends the order. */
export async function moveParcel(shipmentId, status, note, by) {
  const h = (await one(pool, 'SELECT * FROM shipment WHERE uuid = $1', [uuid(shipmentId)])) ?? fail(404, 'NOT_FOUND');
  if (!(NEXT[h.status] ?? []).includes(status)) fail(409, 'STEP_CHANGED');
  const o = await one(pool, 'SELECT * FROM "order" WHERE order_id = $1', [h.shipment_order_id]);
  const said = text(note, 'note', 300, { required: status === 'attempt_fail' });
  if (status === 'returned') return giveBack(o, h, said, by);
  try {
    await updateShipmentStatus(h.uuid, status);
  } catch (e) {
    fail(409, 'STEP_CHANGED', e.message);
  }
  if (said)
    await pool.query(
      'UPDATE vn_ship_event SET note = $2 WHERE event_id = (SELECT max(event_id) FROM vn_ship_event WHERE shipment_id = $1)',
      [h.shipment_id, said]
    );
  return addOrderActivityLog(o.order_id, `${by}: ${PARCEL[status]}${said ? `. ${said}` : ''}`, false, pool);
}
async function giveBack(o, h, note, by) {
  // The step first: a second click finds nothing to do, so the goods come back once.
  const won = await one(
    pool,
    `UPDATE vn_fulfilment SET step = 'returned', updated_at = now() WHERE order_id = $1 AND step = 'sent' RETURNING 1`,
    [o.order_id]
  );
  if (!won) fail(409, 'STEP_CHANGED');
  try {
    if (o.payment_status === 'cod_pending') {
      await updateShipmentStatus(h.uuid, 'returned');
      await cancelOrder(o.uuid, `Giao không thành công${note ? `, ${note}` : ''}`);
    } else {
      // Paid already: the goods come back now, the money through the refund button on the order.
      await updateShipmentStatus(h.uuid, 'returned');
      await tx(async c => {
        await because(c, 'return', `Đơn #${o.order_number}`, by);
        await c.query(
          `UPDATE product_inventory v SET qty = v.qty + i.qty FROM (SELECT product_id, sum(qty)::int qty FROM order_item WHERE order_item_order_id = $1 GROUP BY 1) i WHERE v.product_inventory_product_id = i.product_id`,
          [o.order_id]
        );
      });
    }
  } catch (e) {
    await pool.query(`UPDATE vn_fulfilment SET step = 'sent' WHERE order_id = $1 AND step = 'returned'`, [o.order_id]);
    throw e;
  }
  await addOrderActivityLog(o.order_id, `${by}: ${PARCEL.returned}${note ? `. ${note}` : ''}`, false, pool);
  return { refund: o.payment_status !== 'cod_pending' };
}

/** ---------- Cash the carrier collected ---------- */
export const codList = () =>
  rows(
    pool,
    `SELECT o.uuid AS id, o.order_number AS "number", o.grand_total::float8 AS total, h.carrier, h.tracking_number AS code, f.done_at AS at FROM "order" o JOIN vn_fulfilment f USING (order_id)
  LEFT JOIN LATERAL (SELECT * FROM shipment WHERE shipment_order_id = o.order_id ORDER BY shipment_id DESC LIMIT 1) h ON true WHERE o.payment_status = 'cod_pending' AND o.shipment_status = 'delivered' ORDER BY f.done_at NULLS FIRST LIMIT 500`
  );
export async function settleCod(body, by) {
  const reference = text(body.reference, 'reference', 50);
  if (!Array.isArray(body.orders) || !body.orders.length || body.orders.length > 500)
    fail(400, 'INVALID_INPUT', 'orders is required');
  const done = [];
  const failed = [];
  for (const id of new Set(body.orders)) {
    const o = await one(
      pool,
      `SELECT * FROM "order" WHERE uuid = $1 AND payment_status = 'cod_pending' AND shipment_status = 'delivered'`,
      [uuid(id)]
    );
    try {
      if (!o) fail(409, 'ORDER_NOT_WAITING');
      await confirmOrder(
        o.uuid,
        { method: 'cod', amount: Math.round(Number(o.grand_total)), reference: `${reference}-${o.order_number}` },
        by
      );
      done.push(o.order_number);
    } catch (e) {
      failed.push({ number: o?.order_number ?? id, why: e.message });
    }
  }
  return { done, failed };
}

/** ---------- Stock ---------- */
export const stock = search =>
  rows(
    pool,
    `SELECT p.uuid AS id, p.sku, d.name, ${VARIANT} AS variant, i.qty::int AS qty, s.place, p.status AS "onSale",
    COALESCE((SELECT sum(oi.qty)::int FROM order_item oi JOIN vn_fulfilment f ON f.order_id = oi.order_item_order_id WHERE oi.product_id = p.product_id AND f.step IN ('confirm','pick','pack','ready')), 0) AS held
  FROM product p JOIN product_inventory i ON i.product_inventory_product_id = p.product_id JOIN product_description d ON d.product_description_product_id = p.product_id LEFT JOIN vn_shelf s ON s.product_id = p.product_id
  WHERE i.manage_stock AND ($1 = '' OR p.sku ILIKE '%' || $1 || '%' OR d.name ILIKE '%' || $1 || '%' OR s.place ILIKE $1 || '%') ORDER BY i.qty, p.sku LIMIT 200`,
    [
      String(search ?? '')
        .slice(0, 100)
        .replace(/[\\%_]/g, '\\$&')
    ]
  );
export const moves = async () =>
  (
    await rows(
      pool,
      `SELECT m.move_id::float8 AS id, p.sku, d.name, m.delta, m.balance, m.kind, m.note, m.by_who AS "by", m.at FROM vn_stock_move m JOIN product p USING (product_id) JOIN product_description d ON d.product_description_product_id = p.product_id ORDER BY m.move_id DESC LIMIT 200`
    )
  ).map(m => ({ ...m, label: WHY[m.kind] ?? m.kind }));
/** `receive` adds what arrived; `count` sets what was found on the shelf. All lines, or none. */
export async function changeStock(body, by) {
  const kind = ['receive', 'count'].includes(body.kind) ? body.kind : fail(400, 'INVALID_INPUT', 'kind is not valid');
  const note = text(body.note, 'note', 200);
  if (!Array.isArray(body.lines) || !body.lines.length || body.lines.length > 200)
    fail(400, 'INVALID_INPUT', 'lines is required');
  await tx(async c => {
    await because(c, kind, note, by);
    for (const l of body.lines) {
      const sku = text(l.sku, 'sku', 100);
      const n = integer(l.qty, `Số lượng của ${sku}`, kind === 'receive' ? 1 : 0, 1e6);
      const r = await one(
        c,
        `UPDATE product_inventory i SET qty = ${kind === 'receive' ? 'i.qty + $2' : '$2'}, stock_availability = CASE WHEN ${kind === 'receive' ? 'i.qty + $2' : '$2'} > 0 THEN true ELSE i.stock_availability END FROM product p WHERE p.product_id = i.product_inventory_product_id AND lower(p.sku) = lower($1) RETURNING p.product_id`,
        [sku, n]
      );
      if (!r) fail(404, 'SKU_NOT_FOUND', `Không có mã ${sku}`);
      const place = text(l.place, 'place', 30, { required: false });
      if (place)
        await c.query('INSERT INTO vn_shelf VALUES ($1,$2) ON CONFLICT (product_id) DO UPDATE SET place = $2', [
          r.product_id,
          place.toUpperCase()
        ]);
    }
  });
}

/** ---------- What the customer follows. The address of the page is the key, so it shows no name, phone or address. ---------- */
export async function trackPage(id) {
  const o =
    (await one(
      pool,
      `SELECT o.*, f.step, f.confirmed_at, f.packed_at, f.sent_at, f.done_at FROM "order" o LEFT JOIN vn_fulfilment f USING (order_id) WHERE o.uuid = $1`,
      [uuid(id)]
    )) ?? fail(404, 'NOT_FOUND');
  const [events, items, h] = await Promise.all([
    rows(pool, 'SELECT status, note, at FROM vn_ship_event WHERE order_id = $1 ORDER BY event_id DESC', [o.order_id]),
    rows(
      pool,
      `SELECT i.product_name AS name, i.qty::int AS qty, i.thumbnail AS image, ${VARIANT.replaceAll('p.', 'pr.')} AS variant FROM order_item i LEFT JOIN product pr ON pr.product_id = i.product_id WHERE i.order_item_order_id = $1 ORDER BY i.order_item_id`,
      [o.order_id]
    ),
    one(
      pool,
      'SELECT carrier, tracking_number AS code, tracking_url AS url FROM shipment WHERE shipment_order_id = $1 ORDER BY shipment_id DESC LIMIT 1',
      [o.order_id]
    )
  ]);
  return {
    number: o.order_number,
    total: Number(o.grand_total),
    step: o.status === 'canceled' && o.step !== 'returned' ? 'canceled' : (o.step ?? 'unpaid'),
    label: STEPS[o.step] ?? 'Chờ thanh toán',
    unpaid: waitingMoney(o) && o.status !== 'canceled',
    payUrl: `/payment/${o.uuid}`,
    times: { confirm: o.placed_at, pick: o.confirmed_at, ready: o.packed_at, sent: o.sent_at, done: o.done_at },
    items,
    parcel: h && {
      ...h,
      carrier: getAllCarriers().find(c => c.code === h.carrier && c.code !== 'custom')?.name ?? null
    },
    events: events.map(e => ({ at: e.at, text: PARCEL[e.status] ?? e.status, note: e.note }))
  };
}

const esc = v =>
  String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The paper that goes into the parcel. */
export async function slip(id) {
  const o =
    (await one(
      pool,
      `SELECT o.*, a.recipient, a.telephone, concat_ws(', ', nullif(trim(a.address_line_1), ''), nullif(trim(a.address_line_2), ''), nullif(trim(a.dependent_locality), ''), nullif(trim(a.locality), '')) AS address, a.administrative_area AS area, a.country FROM "order" o LEFT JOIN order_address a ON a.order_address_id = o.shipping_address_id WHERE o.uuid = $1`,
      [uuid(id)]
    )) ?? fail(404, 'NOT_FOUND');
  const items = await rows(
    pool,
    `SELECT i.product_name AS name, i.product_sku AS sku, i.qty::int AS qty, ${VARIANT.replaceAll('p.', 'pr.')} AS variant, s.place FROM order_item i LEFT JOIN product pr ON pr.product_id = i.product_id LEFT JOIN vn_shelf s ON s.product_id = i.product_id WHERE i.order_item_order_id = $1 ORDER BY s.place NULLS LAST`,
    [o.order_id]
  );
  const cash = o.payment_status === 'cod_pending' ? Number(o.grand_total) : 0;
  return {
    html: `<!doctype html><html lang="vi"><meta charset="utf-8"><title>Phiếu giao ${esc(o.order_number)}</title><style>body{font:13px/1.5 Arial,sans-serif;max-width:148mm;margin:8mm auto;color:#000}h1{font-size:20px;margin:0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:8px}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border-bottom:1px solid #999;padding:6px 4px;text-align:left}td:last-child,th:last-child{text-align:right}.cod{border:2px solid #000;padding:10px;font-size:18px;font-weight:bold}@page{size:A5;margin:8mm}</style>
<div class="top"><div><b>${esc(getSettingSync('storeName', ''))}</b><br>${esc(getBaseUrl())}</div><div style="text-align:right"><h1>#${esc(o.order_number)}</h1>${new Date(o.placed_at ?? o.created_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</div></div>
<p><b>${esc(o.recipient)}</b>, ${esc(o.telephone)}<br>${esc(await place(o))}</p>${o.shipping_note ? `<p>Ghi chú: ${esc(o.shipping_note)}</p>` : ''}
<table><tr><th>Kệ</th><th>Hàng</th><th>Mã</th><th>SL</th></tr>${items.map(i => `<tr><td>${esc(i.place ?? '')}</td><td>${esc(i.name)}${i.variant ? `, ${esc(i.variant)}` : ''}</td><td>${esc(i.sku)}</td><td>${i.qty}</td></tr>`).join('')}</table>
<p class="cod">${cash ? `Thu của khách: ${cash.toLocaleString('vi-VN')} ₫` : 'Đã thanh toán, không thu tiền'}</p></html>`
  };
}
