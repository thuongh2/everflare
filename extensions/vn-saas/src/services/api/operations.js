import {
  cancel,
  changeProduct,
  customers,
  getOrder,
  getProduct,
  nextStep,
  orders,
  products,
  setStock,
  ship,
  stockList,
  track
} from './store.js';

/** What a key may be allowed to do. The names are part of the contract with partners: add new ones, never rename. */
export const SCOPES = {
  'products:read': 'Xem sản phẩm',
  'products:write': 'Sửa tên, giá, bật tắt bán',
  'stock:read': 'Xem tồn kho',
  'stock:write': 'Nhập hàng, sửa số tồn',
  'orders:read': 'Xem đơn hàng (có tên, số điện thoại, địa chỉ khách)',
  'orders:write': 'Xác nhận, chuyển bước, hủy đơn, cập nhật giao hàng',
  'customers:read': 'Xem khách hàng (có tên, email)'
};

const str = (description, example, more) => ({ type: 'string', description, example, ...more }),
  num = (description, example, more) => ({ type: 'integer', description, example, ...more }),
  yes = (description, example = true) => ({ type: 'boolean', description, example });
const obj = (properties, required, more) => ({
    type: 'object',
    properties,
    ...(required ? { required } : {}),
    ...more
  }),
  list = (items, more) => ({ type: 'array', items, ...more }),
  ref = name => ({ $ref: `#/components/schemas/${name}` });
const orNull = s => ({ ...s, type: [s.type, 'null'] });
const STEP = ['confirm', 'pick', 'pack', 'ready', 'sent', 'done', 'returned', 'canceled'];
export const SCHEMAS = {
  Product: obj({
    id: str('Mã nội bộ, không đổi', '5b0c1f0e-6a53-4d2e-9d0b-0c9b1c6f7a11', { format: 'uuid' }),
    sku: str('Mã hàng', 'SAI-BAT-CAO-DEN-40'),
    name: str('Tên', 'Giày Bật Cao đen'),
    price: num('Giá bán, đồng', 1590000),
    weight: { type: ['number', 'null'], description: 'Khối lượng', example: 1.1 },
    onSale: yes('Đang bán'),
    stock: { type: ['integer', 'null'], description: 'Số tồn. null: không quản lý tồn', example: 12 },
    options: obj({}, undefined, {
      description: 'Màu, size...',
      additionalProperties: { type: 'string' },
      example: { Màu: 'Đen', 'Size (EU)': '40' }
    }),
    category: orNull(str('Danh mục', 'Bóng rổ')),
    images: list(str('Địa chỉ ảnh', 'https://shop.example/assets/a.jpg')),
    updatedAt: str('Lần sửa gần nhất', '2026-12-23T03:00:00.000Z', { format: 'date-time' })
  }),
  Stock: obj({
    sku: str('Mã hàng', 'SAI-BAT-CAO-DEN-40'),
    stock: num('Số còn bán được. Đơn đã đặt được trừ sẵn', 12),
    held: num('Số nằm trong các đơn chưa giao đi', 2),
    place: orNull(str('Vị trí trên kệ', 'A-03'))
  }),
  Order: obj({
    number: str('Số đơn', '10023'),
    step: str('Bước xử lý', 'confirm', { enum: STEP }),
    paymentStatus: str('Trạng thái thanh toán của EverShop', 'cod_pending'),
    paymentMethod: str('Cách thanh toán', 'cod'),
    currency: str('Tiền tệ', 'VND'),
    subtotal: num('Tiền hàng', 1590000),
    discount: num('Giảm giá', 0),
    shipping: num('Phí giao hàng', 30000),
    total: num('Khách phải trả', 1620000),
    coupon: orNull(str('Mã giảm giá', 'TET26')),
    note: orNull(str('Ghi chú của khách', 'Giao giờ hành chính')),
    placedAt: orNull(str('Lúc đặt', '2026-12-23T03:00:00.000Z', { format: 'date-time' })),
    updatedAt: str('Lần đổi gần nhất', '2026-12-23T03:05:00.000Z', { format: 'date-time' }),
    customer: obj({
      name: orNull(str('Người nhận', 'Lan Nguyễn')),
      email: orNull(str('Email', 'lan@example.com')),
      phone: orNull(str('Số điện thoại', '0900000000'))
    }),
    address: obj(
      {
        line: str('Địa chỉ', '12 Hàng Bông, Hoàn Kiếm'),
        province: orNull(str('Tỉnh, thành phố', 'Hà Nội')),
        country: str('Mã nước', 'VN')
      },
      undefined,
      { type: ['object', 'null'] }
    ),
    items: list(
      obj({
        sku: str('Mã hàng', 'SAI-BAT-CAO-DEN-40'),
        name: str('Tên', 'Giày Bật Cao đen'),
        qty: num('Số lượng', 1),
        price: num('Đơn giá', 1590000),
        total: num('Thành tiền', 1590000)
      })
    ),
    parcel: obj(
      {
        id: str('Mã kiện', '0f0c1f0e-6a53-4d2e-9d0b-0c9b1c6f7a11', { format: 'uuid' }),
        carrier: orNull(str('Đơn vị giao', 'custom')),
        trackingNumber: orNull(str('Mã vận đơn', 'GHN123456')),
        status: str('Trạng thái kiện', 'in_transit')
      },
      undefined,
      { type: ['object', 'null'] }
    )
  }),
  Customer: obj({
    id: str('Mã khách', '7c0c1f0e-6a53-4d2e-9d0b-0c9b1c6f7a11', { format: 'uuid' }),
    name: orNull(str('Tên', 'Lan Nguyễn')),
    email: str('Email', 'lan@example.com'),
    active: yes('Tài khoản còn mở'),
    orders: num('Số đơn chưa hủy', 3),
    spent: num('Tổng tiền các đơn đó', 4770000),
    createdAt: str('Lúc đăng ký', '2026-10-01T03:00:00.000Z', { format: 'date-time' }),
    updatedAt: str('Lần sửa gần nhất', '2026-12-01T03:00:00.000Z', { format: 'date-time' })
  }),
  Error: obj({
    error: obj({
      status: num('Mã HTTP', 404),
      code: str('Mã lỗi, không đổi, dùng để lập trình', 'SKU_NOT_FOUND'),
      message: str('Giải thích bằng tiếng Anh, có thể đổi', 'There is no product with SKU X')
    })
  })
};

const q = (name, schema, description) => ({ name, in: 'query', required: false, description, schema });
const LIMIT = q('limit', { type: 'integer', minimum: 1, maximum: 200, default: 50 }, 'Số dòng mỗi trang'),
  CURSOR = q('cursor', { type: 'string' }, 'Giá trị `next` của trang trước'),
  SINCE = q(
    'updatedSince',
    { type: 'string', format: 'date-time', examples: ['2026-12-01T00:00:00+07:00'] },
    'Chỉ lấy dòng có thay đổi sau lúc này. Bỏ qua khi có `cursor`'
  );
const SKU = {
    name: 'sku',
    in: 'path',
    required: true,
    description: 'Mã hàng, không phân biệt hoa thường',
    schema: { type: 'string' }
  },
  NUMBER = { name: 'number', in: 'path', required: true, description: 'Số đơn', schema: { type: 'string' } };
const page = name =>
  obj({ items: list(ref(name)), next: orNull(str('Dùng làm `cursor` cho trang sau. null: đã hết', null)) });

/** One entry per address: the server and the docs are both made from this list, so they cannot differ. */
export const OPERATIONS = [
  {
    id: 'listProducts',
    method: 'GET',
    path: '/products',
    tag: 'Sản phẩm',
    scope: 'products:read',
    summary: 'Danh sách sản phẩm',
    description: 'Mỗi màu, mỗi size là một dòng có SKU riêng.',
    params: [SINCE, LIMIT, CURSOR],
    returns: page('Product'),
    run: products
  },
  {
    id: 'getProduct',
    method: 'GET',
    path: '/products/{sku}',
    tag: 'Sản phẩm',
    scope: 'products:read',
    summary: 'Một sản phẩm',
    params: [SKU],
    returns: ref('Product'),
    run: getProduct
  },
  {
    id: 'updateProduct',
    method: 'PATCH',
    path: '/products/{sku}',
    tag: 'Sản phẩm',
    scope: 'products:write',
    summary: 'Sửa sản phẩm',
    description: 'Chỉ gửi phần cần đổi.',
    params: [SKU],
    body: obj({ name: str('Tên', 'Giày Bật Cao đen'), price: num('Giá bán, đồng', 1490000), onSale: yes('Đang bán') }),
    returns: ref('Product'),
    run: changeProduct
  },
  {
    id: 'listStock',
    method: 'GET',
    path: '/stock',
    tag: 'Tồn kho',
    scope: 'stock:read',
    summary: 'Số tồn',
    params: [q('sku', { type: 'string' }, 'Một hay nhiều SKU, cách nhau dấu phẩy, tối đa 200'), LIMIT, CURSOR],
    returns: page('Stock'),
    run: stockList
  },
  {
    id: 'changeStock',
    method: 'POST',
    path: '/stock',
    tag: 'Tồn kho',
    scope: 'stock:write',
    summary: 'Nhập hàng hoặc sửa số tồn',
    description:
      '`receive` cộng thêm vào số đang có. `count` đặt lại đúng bằng `qty`. Một mã sai thì cả lần gọi không được ghi. Mọi thay đổi vào nhật ký kho.',
    body: obj(
      {
        kind: str('Kiểu thay đổi', 'receive', { enum: ['receive', 'count'] }),
        note: str('Lý do, tối đa 200 ký tự', 'Phiếu nhập PN-0012'),
        items: list(
          obj(
            {
              sku: str('Mã hàng', 'SAI-BAT-CAO-DEN-40'),
              qty: num('Số lượng', 10, { minimum: 0 }),
              place: str('Vị trí trên kệ, không bắt buộc', 'A-03')
            },
            ['sku', 'qty']
          ),
          { minItems: 1, maxItems: 200 }
        )
      },
      ['kind', 'note', 'items']
    ),
    returns: page('Stock'),
    run: setStock
  },
  {
    id: 'listOrders',
    method: 'GET',
    path: '/orders',
    tag: 'Đơn hàng',
    scope: 'orders:read',
    summary: 'Danh sách đơn',
    description:
      'Xếp từ đơn đổi lâu nhất tới mới nhất. Để đồng bộ: lưu `next` cuối cùng, hoặc gọi lại với `updatedSince` là `updatedAt` lớn nhất đã nhận.',
    params: [q('step', { type: 'string', enum: STEP }, 'Chỉ lấy đơn ở bước này'), SINCE, LIMIT, CURSOR],
    returns: page('Order'),
    run: orders
  },
  {
    id: 'getOrder',
    method: 'GET',
    path: '/orders/{number}',
    tag: 'Đơn hàng',
    scope: 'orders:read',
    summary: 'Một đơn',
    params: [NUMBER],
    returns: ref('Order'),
    run: getOrder
  },
  {
    id: 'advanceOrder',
    method: 'POST',
    path: '/orders/{number}/next',
    tag: 'Đơn hàng',
    scope: 'orders:write',
    summary: 'Chuyển sang bước sau',
    description:
      'Từ `confirm` sang `pick`, rồi `pack`, rồi `ready`. Gửi bước bạn đang thấy; đơn đã đổi bước thì trả lỗi `STEP_CHANGED` nên gọi hai lần cũng không nhảy hai bước. Đơn còn chờ tiền trả lỗi `ORDER_NOT_PAID_YET`.',
    params: [NUMBER],
    body: obj({ from: str('Bước hiện tại của đơn', 'confirm', { enum: ['confirm', 'pick', 'pack'] }) }, ['from']),
    returns: ref('Order'),
    run: nextStep
  },
  {
    id: 'cancelOrder',
    method: 'POST',
    path: '/orders/{number}/cancel',
    tag: 'Đơn hàng',
    scope: 'orders:write',
    summary: 'Hủy đơn chưa giao đi',
    description: 'Hàng được cộng lại vào kho. Không tự hoàn tiền.',
    params: [NUMBER],
    body: obj({ reason: str('Lý do', 'Khách đổi ý') }, ['reason']),
    returns: ref('Order'),
    run: cancel
  },
  {
    id: 'shipOrder',
    method: 'POST',
    path: '/orders/{number}/parcel',
    tag: 'Giao hàng',
    scope: 'orders:write',
    summary: 'Bàn giao cho đơn vị vận chuyển',
    description: 'Đơn phải ở bước `ready`.',
    params: [NUMBER],
    body: obj(
      {
        trackingNumber: str('Mã vận đơn, tối đa 60 ký tự', 'GHN123456'),
        carrier: str('Mã đơn vị trong cửa hàng', 'custom', { default: 'custom' })
      },
      ['trackingNumber']
    ),
    returns: ref('Order'),
    run: ship
  },
  {
    id: 'trackOrder',
    method: 'POST',
    path: '/orders/{number}/parcel/status',
    tag: 'Giao hàng',
    scope: 'orders:write',
    summary: 'Cập nhật trạng thái giao',
    description:
      '`delivered` xong đơn. `returned` cộng hàng lại vào kho; đơn COD được hủy luôn. Sai thứ tự thì trả lỗi `STEP_CHANGED`.',
    params: [NUMBER],
    body: obj(
      {
        status: str('Trạng thái mới', 'delivered', {
          enum: ['in_transit', 'out_for_delivery', 'attempt_fail', 'delivered', 'returned']
        }),
        note: str('Bắt buộc khi `attempt_fail`', 'Khách hẹn lại chiều mai')
      },
      ['status']
    ),
    returns: ref('Order'),
    run: track
  },
  {
    id: 'listCustomers',
    method: 'GET',
    path: '/customers',
    tag: 'Khách hàng',
    scope: 'customers:read',
    summary: 'Danh sách khách có tài khoản',
    params: [SINCE, LIMIT, CURSOR],
    returns: page('Customer'),
    run: customers
  }
];
const routes = OPERATIONS.map(o => ({ ...o, look: new RegExp(`^${o.path.replace(/\{\w+\}/g, '([^/]+)')}$`) }));
/** The entry for this address, with the values from the path; `methods` tells which would have worked. */
export function find(method, path) {
  const here = routes.filter(r => r.look.test(path)),
    o = here.find(r => r.method === method);
  let params = [];
  try {
    if (o) params = o.look.exec(path).slice(1).map(decodeURIComponent);
  } catch {
    return { methods: [] };
  }
  return { operation: o, params, methods: here.map(r => r.method) };
}
