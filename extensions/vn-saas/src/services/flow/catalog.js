import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { one, pool } from '../../lib/core.js';
import { accessFrom } from '../access.js';
import { today } from '../today.js';

const n = (key, label) => ({ key, label, type: 'number' });
const t = (key, label) => ({ key, label, type: 'text' });
const yes = (key, label) => ({ key, label, type: 'yesno' });
const pickOne = (key, label, options) => ({ key, label, type: 'choice', options });

const PAID = { waiting: 'Chưa thanh toán', paid: 'Đã thanh toán', refunded: 'Đã hoàn tiền', canceled: 'Đã hủy' };
const SHIP = { pending: 'Chờ giao', shipped: 'Đang giao', delivered: 'Đã giao', canceled: 'Đã hủy' };
const STEP = {
  confirm: 'Chờ xác nhận',
  pick: 'Chờ lấy hàng',
  pack: 'Chờ đóng gói',
  ready: 'Chờ bàn giao',
  sent: 'Đang giao',
  done: 'Đã giao',
  returned: 'Hoàn về kho',
  canceled: 'Đã hủy'
};
const PLAN = {
  incomplete: 'Chờ thanh toán lần đầu',
  trialing: 'Dùng thử',
  active: 'Đang dùng',
  past_due: 'Quá hạn',
  canceled: 'Đã kết thúc'
};
const customer = [
  t('customer.name', 'Tên khách'),
  t('customer.email', 'Email khách'),
  t('customer.phone', 'Số điện thoại khách'),
  yes('customer.member', 'Khách có tài khoản'),
  n('customer.orders', 'Số đơn khách đã đặt'),
  n('customer.spent', 'Tổng tiền khách đã trả')
];
const order = [
  t('order.number', 'Mã đơn'),
  n('order.total', 'Tổng tiền đơn'),
  n('order.quantity', 'Số sản phẩm'),
  pickOne('order.payment', 'Tình trạng thanh toán', PAID),
  pickOne('order.shipping', 'Tình trạng giao hàng', SHIP),
  yes('order.canceled', 'Đơn đã hủy'),
  pickOne('order.method_code', 'Cách thanh toán', {
    cod: 'Thanh toán khi nhận hàng',
    bank_transfer: 'Chuyển khoản ngân hàng',
    payos: 'payOS',
    vnpay: 'VNPay',
    momo: 'MoMo',
    zalopay: 'ZaloPay',
    demo: 'Cổng thử'
  }),
  t('order.method', 'Tên cách thanh toán'),
  pickOne('order.step', 'Bước xử lý ở kho', STEP),
  t('order.tracking', 'Mã vận đơn'),
  t('order.track_url', 'Link khách theo dõi đơn'),
  t('order.items', 'Tên các sản phẩm'),
  t('order.coupon', 'Mã giảm giá đã dùng'),
  t('order.note', 'Ghi chú của khách'),
  t('order.province', 'Tỉnh/Thành phố giao hàng'),
  t('order.pay_url', 'Link thanh toán'),
  t('order.admin_url', 'Link đơn trong quản trị'),
  ...customer
];
const plan = [
  t('plan.name', 'Tên gói'),
  pickOne('plan.status', 'Tình trạng gói', PLAN),
  n('plan.price', 'Giá gói'),
  t('plan.ends', 'Ngày hết kỳ'),
  t('plan.organization', 'Tổ chức'),
  t('plan.url', 'Link quản lý gói'),
  t('customer.name', 'Tên khách'),
  t('customer.email', 'Email khách'),
  yes('customer.member', 'Khách có tài khoản')
];
const shop = [t('shop.name', 'Tên cửa hàng'), t('shop.url', 'Địa chỉ cửa hàng'), t('today', 'Ngày hôm nay')];

const HISTORY = `(SELECT count(*) FROM "order" x WHERE x.status <> 'canceled' AND (x.customer_id = $C OR ($C IS NULL AND lower(x.customer_email) = lower($E))))::int`;
const SPENT = `(SELECT COALESCE(sum(x.grand_total), 0) FROM "order" x WHERE x.status <> 'canceled' AND x.payment_status ~ '^paid$|_captured$' AND (x.customer_id = $C OR ($C IS NULL AND lower(x.customer_email) = lower($E))))::float8`;
const history = (c, e) =>
  `${HISTORY.replaceAll('$C', c).replaceAll('$E', e)} AS orders, ${SPENT.replaceAll('$C', c).replaceAll('$E', e)} AS spent`;
const paid = s =>
  /^paid$|_captured$/.test(s) ? 'paid' : /refunded$/.test(s) ? 'refunded' : s === 'canceled' ? 'canceled' : 'waiting';
const vnDay = d =>
  new Date(d).toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });

async function loadOrder(id) {
  const o = await one(
    pool,
    `SELECT o.*, COALESCE(o.customer_full_name, s.recipient, b.recipient) AS who, COALESCE(s.telephone, b.telephone) AS phone, to_jsonb(s) AS ship,
      (SELECT f.step FROM vn_fulfilment f WHERE f.order_id = o.order_id) AS step, (SELECT h.tracking_number FROM shipment h WHERE h.shipment_order_id = o.order_id ORDER BY h.shipment_id DESC LIMIT 1) AS tracking,
      (SELECT string_agg(i.qty || ' x ' || i.product_name, ', ' ORDER BY i.order_item_id) FROM order_item i WHERE i.order_item_order_id = o.order_id) AS items, ${history('o.customer_id', 'o.customer_email')}
    FROM "order" o LEFT JOIN order_address s ON s.order_address_id = o.shipping_address_id LEFT JOIN order_address b ON b.order_address_id = o.billing_address_id WHERE o.order_id = $1`,
    [id]
  );
  return (
    o && {
      subject: `Đơn #${o.order_number}`,
      customerId: o.customer_id,
      orderId: o.order_id,
      data: {
        order: {
          number: o.order_number,
          total: Number(o.grand_total),
          quantity: Number(o.total_qty),
          payment: paid(o.payment_status),
          shipping: o.shipment_status,
          canceled: o.status === 'canceled',
          method: o.payment_method_name ?? '',
          method_code: o.payment_method ?? '',
          step: o.step ?? '',
          tracking: o.tracking ?? '',
          track_url: `${getBaseUrl()}/don-hang/${o.uuid}`,
          items: o.items ?? '',
          coupon: o.coupon ?? '',
          note: o.shipping_note ?? '',
          province: o.ship?.province ?? o.ship?.administrative_area ?? '',
          pay_url: `${getBaseUrl()}/payment/${o.uuid}`,
          admin_url: `${getBaseUrl()}/admin/order/edit/${o.uuid}`
        },
        customer: {
          name: o.who ?? '',
          email: o.customer_email ?? '',
          phone: o.phone ?? '',
          member: !!o.customer_id,
          orders: o.orders,
          spent: o.spent
        }
      }
    }
  );
}
async function loadPlan(id) {
  const s = await one(
    pool,
    `SELECT s.*, p.name AS plan, g.name AS organization, c.customer_id, c.full_name, c.email FROM saas_subscription s JOIN saas_plan p USING (plan_id) JOIN saas_organization g USING (organization_id)
    LEFT JOIN LATERAL (SELECT cu.* FROM saas_organization_member m JOIN customer cu USING (customer_id) WHERE m.organization_id = g.organization_id AND m.role = 'owner' ORDER BY cu.customer_id LIMIT 1) c ON true WHERE s.subscription_id = $1`,
    [id]
  );
  return (
    s && {
      subject: `${s.organization}, gói ${s.plan}`,
      customerId: s.customer_id,
      data: {
        plan: {
          name: s.plan,
          status: s.status,
          price: Number(s.price),
          ends: vnDay(s.current_period_end),
          organization: s.organization,
          url: `${getBaseUrl()}/account/organization`
        },
        customer: { name: s.full_name ?? '', email: s.email ?? '', member: true }
      }
    }
  );
}
const last = (sql, args) => one(pool, sql, args).then(r => r?.id ?? null);
const KINDS = {
  order: {
    fields: order,
    load: loadOrder,
    sample: () => last('SELECT order_id AS id FROM "order" ORDER BY order_id DESC LIMIT 1')
  },
  plan: {
    fields: plan,
    load: loadPlan,
    sample: () => last('SELECT subscription_id AS id FROM saas_subscription ORDER BY subscription_id DESC LIMIT 1')
  },
  invoice: {
    fields: [n('invoice.total', 'Số tiền đã trả'), ...plan],
    sample: () =>
      last(`SELECT invoice_id AS id FROM saas_invoice WHERE status = 'paid' ORDER BY invoice_id DESC LIMIT 1`),
    load: async id => {
      const i = await one(pool, 'SELECT total, subscription_id FROM saas_invoice WHERE invoice_id = $1', [id]);
      const p = i && (await loadPlan(i.subscription_id));
      return p && { ...p, data: { ...p.data, invoice: { total: Number(i.total) } } };
    }
  },
  product: {
    fields: [
      t('product.name', 'Tên sản phẩm'),
      t('product.sku', 'SKU'),
      n('product.stock', 'Tồn kho'),
      n('product.price', 'Giá'),
      yes('product.on_sale', 'Đang bán'),
      t('product.admin_url', 'Link sản phẩm trong quản trị')
    ],
    sample: () => last('SELECT product_inventory_product_id AS id FROM product_inventory ORDER BY qty LIMIT 1'),
    load: async id => {
      const p = await one(
        pool,
        'SELECT p.uuid, p.sku, p.price, p.status, d.name, i.qty FROM product p JOIN product_description d ON d.product_description_product_id = p.product_id JOIN product_inventory i ON i.product_inventory_product_id = p.product_id WHERE p.product_id = $1',
        [id]
      );
      return (
        p && {
          subject: `${p.name} (${p.sku})`,
          sku: p.sku,
          data: {
            product: {
              name: p.name,
              sku: p.sku,
              stock: p.qty,
              price: Number(p.price),
              on_sale: !!p.status,
              admin_url: `${getBaseUrl()}/admin/products/edit/${p.uuid}`
            }
          }
        }
      );
    }
  },
  message: {
    fields: [
      t('message.name', 'Người gửi'),
      t('message.email', 'Email người gửi'),
      t('message.subject', 'Tiêu đề'),
      t('message.text', 'Nội dung')
    ],
    sample: () => last('SELECT contact_submission_id AS id FROM contact_submission ORDER BY 1 DESC LIMIT 1'),
    load: async id => {
      const m = await one(pool, 'SELECT * FROM contact_submission WHERE contact_submission_id = $1', [id]);
      return (
        m && {
          subject: `Tin nhắn của ${m.name || 'khách'}`,
          data: {
            message: { name: m.name ?? '', email: m.email ?? '', subject: m.subject ?? '', text: m.message ?? '' },
            customer: { name: m.name ?? '', email: m.email ?? '' }
          }
        }
      );
    }
  },
  customer: {
    fields: customer,
    sample: () => last('SELECT customer_id AS id FROM customer ORDER BY customer_id DESC LIMIT 1'),
    load: async id => {
      const c = await one(
        pool,
        `SELECT c.*, ${history('c.customer_id', 'c.email')} FROM customer c WHERE c.customer_id = $1`,
        [id]
      );
      return (
        c && {
          subject: c.full_name,
          customerId: c.customer_id,
          data: {
            customer: { name: c.full_name, email: c.email, phone: '', member: true, orders: c.orders, spent: c.spent }
          }
        }
      );
    }
  },
  payment: {
    fields: [n('payment.amount', 'Số tiền'), t('payment.method', 'Cổng thanh toán'), t('payment.problem', 'Vấn đề')],
    sample: () => last('SELECT payment_id AS id FROM saas_payment ORDER BY payment_id DESC LIMIT 1'),
    load: async id => {
      const p = await one(pool, 'SELECT * FROM saas_payment WHERE payment_id = $1', [id]);
      return (
        p && {
          subject: `Khoản tiền ${Number(p.amount).toLocaleString('vi-VN')} ₫`,
          data: { payment: { amount: Number(p.amount), method: p.provider, problem: p.note ?? '' } }
        }
      );
    }
  },
  clock: {
    fields: [
      n('report.yesterday_total', 'Doanh số hôm qua'),
      n('report.yesterday_orders', 'Số đơn hôm qua'),
      n('report.today_total', 'Doanh số hôm nay'),
      n('report.today_orders', 'Số đơn hôm nay'),
      n('report.month_total', 'Doanh số tháng này'),
      n('report.to_ship', 'Số đơn chờ giao'),
      n('report.transfers', 'Số chuyển khoản chờ xác nhận'),
      n('report.low_stock', 'Số mẫu sắp hết hàng')
    ],
    sample: async () => 0,
    load: async () => {
      const { sales, figures, todo } = await today('7', accessFrom('*'));
      return {
        subject: `Lịch ${vnDay(new Date())}`,
        data: {
          report: {
            yesterday_total: figures.yesterday,
            yesterday_orders: sales.at(-2)?.orders ?? 0,
            today_total: figures.today,
            today_orders: figures.orders,
            month_total: figures.month,
            to_ship: todo.ship,
            transfers: todo.transfers,
            low_stock: todo.low
          }
        }
      };
    }
  }
};

/** What can start a workflow. */
export const TRIGGERS = {
  order_new: { label: 'Có đơn hàng mới', kind: 'order' },
  order_paid: { label: 'Đơn đã thanh toán', kind: 'order' },
  order_confirmed: { label: 'Đơn được xác nhận', kind: 'order' },
  order_packed: { label: 'Đơn đã đóng gói', kind: 'order' },
  order_shipped: { label: 'Đơn bắt đầu giao', kind: 'order' },
  order_out: { label: 'Bưu tá đang giao tới khách', kind: 'order' },
  delivery_failed: { label: 'Giao không thành công', kind: 'order' },
  order_returned: { label: 'Hàng hoàn về kho', kind: 'order' },
  order_delivered: { label: 'Đơn đã giao xong', kind: 'order' },
  order_canceled: { label: 'Đơn bị hủy', kind: 'order' },
  order_refunded: { label: 'Đơn được hoàn tiền', kind: 'order' },
  customer_new: { label: 'Khách đăng ký tài khoản', kind: 'customer' },
  message_new: { label: 'Khách gửi tin nhắn liên hệ', kind: 'message' },
  low_stock: { label: 'Sản phẩm còn từ 2 cái trở xuống', kind: 'product' },
  plan_started: { label: 'Gói thuê bao bắt đầu', kind: 'plan' },
  plan_paid: { label: 'Khách trả tiền gói thuê bao', kind: 'invoice' },
  plan_overdue: { label: 'Gói thuê bao quá hạn', kind: 'plan' },
  plan_ended: { label: 'Gói thuê bao kết thúc', kind: 'plan' },
  payment_review: { label: 'Có khoản tiền không khớp', kind: 'payment' },
  schedule: { label: 'Theo lịch', kind: 'clock' }
};
export const fieldsOf = trigger => [...KINDS[TRIGGERS[trigger].kind].fields, ...shop];
export const kindOf = trigger => TRIGGERS[trigger].kind;
export const sampleOf = trigger => KINDS[kindOf(trigger)].sample();
/** The facts as they are now. Loaded again before every step, because hours or days may have passed. */
export async function load(trigger, ref) {
  const got = await KINDS[kindOf(trigger)].load(ref);
  if (!got) return null;
  const {
    rows: [name]
  } = await pool.query(`SELECT value FROM setting WHERE name = 'storeName'`);
  return {
    ...got,
    data: { ...got.data, shop: { name: name?.value ?? '', url: getBaseUrl() }, today: vnDay(new Date()) }
  };
}

/** ---------- Conditions ---------- */
export const OPS = {
  number: { gte: 'từ … trở lên', gt: 'lớn hơn', lte: 'từ … trở xuống', lt: 'nhỏ hơn', eq: 'bằng', ne: 'khác' },
  text: {
    has: 'có chứa',
    hasnt: 'không chứa',
    eq: 'là',
    ne: 'không phải là',
    empty: 'để trống',
    filled: 'có nội dung'
  },
  choice: { eq: 'là', ne: 'không phải là' },
  yesno: { eq: 'là' }
};
