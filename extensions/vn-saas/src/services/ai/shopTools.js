import { int, num, obj, opt, str } from '@earendil-works/pi-schema';
import { one, pool, rows, settings } from '../../lib/core.js';
import { result, stop, vnd } from './tools.js';

const OPTION = code =>
  `(SELECT x.option_text FROM product_attribute_value_index x JOIN attribute a USING (attribute_id) WHERE x.product_id = p.product_id AND a.attribute_code = '${code}' LIMIT 1)`;
/** Only what the shop itself shows: products on sale, in stock or not. */
const SHOP = `SELECT p.sku, d.name, d.meta_description AS about, p.price::float8 AS price, (NOT i.manage_stock OR i.qty > 0) AS available, ${OPTION('mau_sac')} AS colour, ${OPTION('co_giay')} AS size, c.name AS category, COALESCE(u.request_path, '/product/' || p.uuid) AS url,
  (SELECT m.origin_image FROM product_image m WHERE m.product_image_product_id = p.product_id ORDER BY m.is_main DESC, m.product_image_id LIMIT 1) AS image
  FROM product p JOIN product_description d ON d.product_description_product_id = p.product_id JOIN product_inventory i ON i.product_inventory_product_id = p.product_id
  LEFT JOIN category_description c ON c.category_description_category_id = p.category_id LEFT JOIN url_rewrite u ON u.entity_uuid = p.uuid
  LEFT JOIN variant_group g ON g.variant_group_id = p.variant_group_id
  WHERE p.status AND (p.visibility OR g.visibility)`;
/** Plain text of an EditorJS page. */
function plain(content) {
  const out = [];
  const walk = v => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object')
      Object.entries(v).forEach(([k, x]) =>
        typeof x === 'string'
          ? ['text', 'html', 'caption'].includes(k) && out.push(x)
          : k === 'items'
            ? x.forEach(i => out.push(`- ${typeof i === 'string' ? i : (i?.content ?? '')}`))
            : walk(x)
      );
  };
  walk(typeof content === 'string' ? JSON.parse(content) : content);
  return out
    .join('\n')
    .replace(/<\/t[dh]>/g, ' | ')
    .replace(/<\/tr>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .slice(0, 6000);
}
const PAGES = `SELECT d.url_key, d.name, d.content FROM cms_page p JOIN cms_page_description d ON d.cms_page_description_cms_page_id = p.cms_page_id WHERE p.status`;

export const shopTools = [
  {
    name: 'search_products',
    label: 'Tìm giày',
    description:
      'Search the shop. All filters are optional. Each row is one model and colour with the sizes that are in stock now.',
    parameters: obj({
      text: opt(str({ description: 'Model name or a word from its description', maxLength: 80 })),
      category: opt(str({ maxLength: 60 })),
      colour: opt(str({ maxLength: 40 })),
      size: opt(str({ maxLength: 10 })),
      max_price: opt(num({ minimum: 0 }))
    }),
    run: async ({ text, category, colour, size, max_price: max }) => {
      const list = await rows(
        pool,
        `SELECT * FROM (${SHOP}) t WHERE ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR about ILIKE '%' || $1 || '%') AND ($2::text IS NULL OR category ILIKE '%' || $2 || '%') AND ($3::text IS NULL OR colour ILIKE '%' || $3 || '%') AND ($4::float8 IS NULL OR price <= $4) ORDER BY name, colour, size LIMIT 400`,
        [text ?? null, category ?? null, colour ?? null, max ?? null]
      );
      const groups = [...Map.groupBy(list, p => `${p.name}|${p.colour}`).values()]
        .map(g => ({
          ...g[0],
          sizes: g.filter(p => p.available).map(p => p.size),
          pick: g.find(p => p.size === size && p.available) ?? g.find(p => p.available) ?? g[0]
        }))
        .filter(g => !size || g.sizes.includes(size))
        .slice(0, 12);
      const all = groups.length
        ? undefined
        : (await rows(pool, `SELECT DISTINCT category FROM (${SHOP}) t WHERE category IS NOT NULL`)).map(
            r => r.category
          );
      return result(
        groups.length
          ? groups.map(g => ({
              model: g.name,
              colour: g.colour,
              category: g.category,
              price: g.price,
              sizes_in_stock: g.sizes,
              about: g.about
            }))
          : { found: 0, categories_in_this_shop: all },
        {
          products: groups.slice(0, 4).map(g => ({
            name: [g.name, g.colour].filter(Boolean).join(', '),
            price: vnd(g.price),
            url: g.pick.url,
            image: g.image
          }))
        }
      );
    }
  },

  {
    name: 'read_shop_page',
    label: 'Đọc thông tin cửa hàng',
    description: 'Read a page of the shop: size guide, returns, delivery, about. Without a page name, lists the pages.',
    parameters: obj({ page: opt(str({ maxLength: 120 })) }),
    run: async ({ page }) => {
      const list = await rows(pool, PAGES);
      const found =
        page &&
        list.find(p => [p.url_key, p.name.toLowerCase()].includes(page.trim().toLowerCase().replace(/^\//, '')));
      return found
        ? result({ page: found.name, text: plain(found.content) }, { link: [`/${found.url_key}`, found.name] })
        : result({ pages: list.map(p => ({ page: p.url_key, name: p.name })) });
    }
  },

  {
    name: 'add_to_cart',
    label: 'Thêm vào giỏ',
    description:
      "Put a shoe in the visitor's cart. Needs the exact model, colour and size, which the visitor must have chosen.",
    parameters: obj({ model: str(), colour: str(), size: str(), quantity: opt(int({ minimum: 1, maximum: 10 })) }),
    run: async ({ model, colour, size, quantity = 1 }, { api }) => {
      const p =
        (await one(
          pool,
          `SELECT * FROM (${SHOP}) t WHERE lower(name) = lower($1) AND lower(colour) = lower($2) AND size = $3`,
          [model.trim(), colour.trim(), size.trim()]
        )) ?? stop('No such model, colour and size. Search again.');
      if (!p.available) stop('This size is sold out');
      const { count } = await api('POST', '/cart/mine/items', { sku: p.sku, qty: String(quantity) });
      return result(
        { added: `${p.name}, ${p.colour}, size ${p.size}`, items_in_cart: count },
        { title: `${quantity} × ${p.name}, ${p.colour}, size ${p.size}`, link: ['/cart', 'Xem giỏ hàng'], cart: true }
      );
    }
  },

  {
    name: 'my_orders',
    label: 'Xem đơn của tôi',
    description: 'Recent orders of the visitor. Works only when they are logged in.',
    parameters: obj({}),
    run: async (_, { customer }) => {
      if (!customer)
        return result(
          'The visitor is not logged in. Tell them to log in at /account/login, or to use the link in their order email.',
          { link: ['/account/login', 'Đăng nhập'] }
        );
      return result(
        await rows(
          pool,
          `SELECT order_number AS number, to_char(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'DD/MM/YYYY') AS date, grand_total::float8 AS total, payment_status AS payment, shipment_status AS shipping, status FROM "order" WHERE customer_id = $1 ORDER BY order_id DESC LIMIT 10`,
          [customer.customer_id]
        ),
        { link: ['/account', 'Mở tài khoản'] }
      );
    }
  }
];

export const shopPrompt = ({
  storeName
}) => `Bạn là trợ lý AI của ${storeName || 'cửa hàng'}, một cửa hàng giày trên mạng ở Việt Nam. Bạn giúp khách tìm giày, chọn size, thêm vào giỏ và hiểu chính sách.

- Dùng công cụ để tra giày, giá, size còn hàng và chính sách. Không đoán, không bịa. Công cụ không có thì nói là bạn không biết.
- Muốn tư vấn size: đọc trang chọn size, hỏi chiều dài bàn chân tính bằng cm nếu khách chưa nói.
- Chỉ thêm vào giỏ khi khách đã chọn rõ mẫu, màu và size.
- Chỗ nào trong trang chính sách có dạng "[Điền: ...]" nghĩa là cửa hàng chưa viết. Hãy nói cửa hàng chưa công bố, đừng tự nghĩ ra.
- Không hứa giảm giá, thời gian giao hay đổi trả ngoài những gì trang cửa hàng ghi. Không nhận thông tin thẻ, mật khẩu hay mã OTP.
- Việc không liên quan đến cửa hàng thì từ chối nhẹ nhàng trong một câu.
- Ảnh, giá và đường dẫn sản phẩm đã hiện thành thẻ bên dưới câu trả lời, nên đừng liệt kê lại hết. Viết chữ thường, không dùng Markdown, tối đa 4 câu, theo ngôn ngữ của khách.${settings().aiShopNote ? `\n\nGhi chú của cửa hàng:\n${settings().aiShopNote}` : ''}`;
