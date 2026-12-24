import { KINDS, SOON } from '../legal/requests.js';
import { METHODS } from '../pay/providers.js';
import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { one, pool } from '../../lib/core.js';

const vnd = n => `${Math.round(Number(n)).toLocaleString('vi-VN')} ₫`;
const cut = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);
const link = path => `${getBaseUrl()}${path}`;
const lines = (...parts) => parts.filter(Boolean).join('\n');

/** Orders: name, total and items. Phone, email and address stay in the store. */
const order = (title, extra) => async id => {
  const o = await one(
    pool,
    `SELECT o.*, COALESCE(o.customer_full_name, b.recipient, s.recipient) AS who,
      (SELECT string_agg(i.qty || ' × ' || i.product_name || COALESCE(' (' || (SELECT string_agg(v->>'option_text', ', ') FROM jsonb_array_elements(CASE WHEN i.variant_options::text LIKE '[%' THEN i.variant_options::jsonb ELSE '[]' END) v) || ')', ''), E'\n' ORDER BY i.order_item_id) FROM order_item i WHERE i.order_item_order_id = o.order_id) AS items
    FROM "order" o LEFT JOIN order_address b ON b.order_address_id = o.billing_address_id LEFT JOIN order_address s ON s.order_address_id = o.shipping_address_id WHERE o.order_id = $1`,
    [id]
  );
  return (
    o &&
    lines(
      `${title} #${o.order_number}`,
      [o.who, vnd(o.grand_total)].filter(Boolean).join(', '),
      extra?.(o),
      link(`/admin/order/edit/${o.uuid}`)
    )
  );
};

/** Every notification staff can switch on. `text` returns what to send, or null when the thing is gone. */
export const EVENTS = {
  order_new: {
    label: 'Đơn hàng mới',
    text: order('Đơn mới', o =>
      lines(
        cut(o.items, 900),
        o.payment_method_name && `Thanh toán: ${o.payment_method_name}`,
        o.shipping_note && `Ghi chú: ${cut(o.shipping_note, 300)}`
      )
    )
  },
  order_paid: { label: 'Đơn đã thanh toán', text: order('Đã nhận tiền đơn') },
  order_delivered: {
    label: 'Đơn đã giao xong',
    text: order('Đã giao đơn', o => /pending/.test(o.payment_status) && 'Chưa ghi nhận tiền')
  },
  delivery_failed: { label: 'Giao không thành công', text: order('Giao không thành công đơn') },
  order_returned: {
    label: 'Hàng hoàn về kho',
    text: order(
      'Hàng đã hoàn về kho, đơn',
      o => !/^cod/.test(o.payment_method ?? '') && 'Khách đã trả tiền: nhớ hoàn tiền ở trang đơn'
    )
  },
  order_canceled: { label: 'Đơn bị hủy', text: order('Đã hủy đơn') },
  order_refunded: { label: 'Hoàn tiền', text: order('Đã hoàn tiền đơn') },
  low_stock: {
    label: 'Sản phẩm còn từ 2 cái trở xuống',
    text: async id => {
      const p = await one(
        pool,
        `SELECT p.sku, p.uuid, d.name, i.qty FROM product p JOIN product_description d ON d.product_description_product_id = p.product_id JOIN product_inventory i ON i.product_inventory_product_id = p.product_id WHERE p.product_id = $1`,
        [id]
      );
      return (
        p &&
        lines(
          p.qty > 0 ? `Sắp hết hàng: ${p.name}` : `Hết hàng: ${p.name}`,
          `${p.sku}, còn ${p.qty}`,
          link(`/admin/products/edit/${p.uuid}`)
        )
      );
    }
  },
  message_new: {
    label: 'Khách gửi tin nhắn liên hệ',
    text: async id => {
      const m = await one(pool, 'SELECT * FROM contact_submission WHERE contact_submission_id = $1', [id]);
      return (
        m &&
        lines(
          `Tin nhắn mới từ ${m.name || 'khách'}`,
          m.subject,
          cut(m.message, 500),
          link('/admin/contact-submissions')
        )
      );
    }
  },
  customer_new: {
    label: 'Khách đăng ký tài khoản',
    text: async id => {
      const c = await one(pool, 'SELECT full_name FROM customer WHERE customer_id = $1', [id]);
      return c && lines(`Khách mới đăng ký: ${c.full_name}`, link('/admin/customers'));
    }
  },
  plan_paid: {
    label: 'Khách trả tiền gói thuê bao',
    text: async id => {
      const i = await one(
        pool,
        'SELECT i.total, i.lines, o.name FROM saas_invoice i JOIN saas_organization o USING (organization_id) WHERE i.invoice_id = $1',
        [id]
      );
      return (
        i &&
        lines(
          `${i.name} đã trả ${vnd(i.total)}`,
          cut(i.lines.map(l => l.description).join(', '), 300),
          link('/admin/saas/subscriptions')
        )
      );
    }
  },
  payment_review: {
    label: 'Tiền nhận được không khớp đơn hoặc hóa đơn',
    text: async id => {
      const p = await one(
        pool,
        'SELECT p.amount, p.provider, p.note, o.order_number FROM saas_payment p LEFT JOIN "order" o USING (order_id) WHERE p.payment_id = $1',
        [id]
      );
      return (
        p &&
        lines(
          `Nhận ${vnd(p.amount)} qua ${METHODS[p.provider] ?? p.provider} nhưng không ghi vào ${p.order_number ? `đơn #${p.order_number}` : 'hóa đơn gói'} được`,
          p.order_number && p.note,
          'Cần kiểm tra',
          link('/admin/saas/payments')
        )
      );
    }
  },
  einvoice_problem: {
    label: 'Hóa đơn điện tử bị lỗi',
    text: async id => {
      const e = await one(
        pool,
        `SELECT e.last_error, o.order_number FROM saas_einvoice e LEFT JOIN "order" o USING (order_id) WHERE e.einvoice_id = $1`,
        [id]
      );
      return (
        e &&
        lines(
          `Hóa đơn điện tử ${e.order_number ? `của đơn #${e.order_number}` : 'của gói thuê bao'} bị lỗi`,
          cut(e.last_error, 300),
          link('/admin/saas/einvoices')
        )
      );
    }
  },
  ai_approval: {
    label: 'AI bên ngoài xin duyệt một việc',
    text: async id => {
      const a = await one(
        pool,
        'SELECT a.body, c.name FROM mcp_approval a JOIN mcp_connection c USING (connection_id) WHERE a.approval_id = $1',
        [id]
      );
      return a && lines(`${a.name} xin duyệt:`, cut(a.body, 600), link('/admin/setting/mcp'));
    }
  },
  flow_failed: {
    label: 'Workflow bị lỗi',
    text: async id => {
      const r = await one(
        pool,
        'SELECT r.error, r.subject, f.name, f.uuid FROM flow_run r JOIN flow f USING (flow_id) WHERE r.run_id = $1',
        [id]
      );
      return (
        r && lines(`Workflow "${r.name}" bị lỗi`, r.subject, cut(r.error, 300), link(`/admin/saas/workflows/${r.uuid}`))
      );
    }
  },
  data_request: {
    label: 'Khách gửi yêu cầu, khiếu nại',
    text: async id => {
      const r = await one(pool, 'SELECT code, kind, due FROM vn_request WHERE request_id = $1', [id]);
      return (
        r &&
        lines(
          `Yêu cầu mới ${r.code}: ${KINDS[r.kind].label}`,
          `Hạn xử lý: ${r.due.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
          link('/admin/saas/requests')
        )
      );
    }
  },
  legal_deadline: {
    label: 'Sắp hết hạn yêu cầu, sự cố dữ liệu',
    text: async () => {
      const [q, i] = await Promise.all([
        one(pool, `SELECT count(*)::int n FROM vn_request WHERE ${SOON}`),
        one(pool, `SELECT count(*)::int n FROM vn_incident WHERE reported_at IS NULL AND closed_at IS NULL`)
      ]);
      return q.n + i.n
        ? lines(
            q.n && `${q.n} yêu cầu sắp hoặc đã quá hạn`,
            i.n && `${i.n} sự cố dữ liệu chưa báo cơ quan chuyên trách (hạn 72 giờ)`,
            link(q.n ? '/admin/saas/requests' : '/admin/saas/compliance#incidents')
          )
        : null;
    }
  },
  deletion_request: {
    label: 'Khách yêu cầu xóa dữ liệu cá nhân',
    text: async () => lines('Có khách yêu cầu xóa dữ liệu cá nhân', link('/admin/saas/requests'))
  }
};
