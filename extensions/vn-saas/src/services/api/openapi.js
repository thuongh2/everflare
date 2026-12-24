import { getBaseUrl } from '@evershop/evershop/lib/util/getBaseUrl';
import { getSettingSync } from '@evershop/evershop/setting/services';
import { OPERATIONS, SCHEMAS, SCOPES } from './operations.js';

const INTRO = `API để phần mềm khác làm việc với cửa hàng: lấy đơn, sửa giá, đồng bộ tồn kho, cập nhật giao hàng.

## Bắt đầu

1. Chủ cửa hàng vào **Cài đặt, API cho đối tác**, tạo khóa và chọn quyền.
2. Gửi khóa trong mọi lần gọi:

\`\`\`bash
curl BASE/orders?step=confirm -H "Authorization: Bearer vnk_..."
\`\`\`

Khóa chỉ dùng ở máy chủ. Đừng để trong trang web hay ứng dụng điện thoại, vì ai cũng đọc được.

## Kết quả

Thành công trả \`{ "data": ... }\`. Lỗi trả \`{ "error": { "status", "code", "message" } }\`. Hãy lập trình theo \`code\`.

| HTTP | code | Nghĩa |
|---|---|---|
| 400 | \`INVALID_INPUT\`, \`INVALID_JSON\` | Dữ liệu gửi lên chưa đúng |
| 401 | \`API_KEY_INVALID\` | Khóa sai, hết hạn hoặc đã thu hồi |
| 403 | \`SCOPE_MISSING\` | Khóa không có quyền này |
| 404 | \`SKU_NOT_FOUND\`, \`ORDER_NOT_FOUND\`, \`NOT_FOUND\` | Không có |
| 405 | \`METHOD_NOT_ALLOWED\` | Địa chỉ đúng, phương thức sai |
| 409 | \`STEP_CHANGED\`, \`ORDER_NOT_PAID_YET\`, \`NO_PARCEL\`, \`CANNOT_CANCEL\`, \`CANNOT_SHIP\`, \`CANNOT_CHANGE\` | Đơn hoặc sản phẩm không ở trạng thái làm được việc này |
| 415 | \`JSON_REQUIRED\` | Thiếu \`Content-Type: application/json\` |
| 429 | | Gọi quá nhanh. Mặc định 120 lần mỗi phút cho một địa chỉ IP |

Tiền là số nguyên, đơn vị đồng. Thời gian theo ISO 8601.

## Danh sách dài

Mỗi trang có \`items\` và \`next\`. Gửi \`next\` làm \`cursor\` để lấy trang sau, tới khi \`next\` là \`null\`.

## Webhook

Thay vì hỏi liên tục, cửa hàng có thể báo cho bạn khi có việc mới. Chủ cửa hàng tạo ở mục **Webhooks** trong trang quản trị và đưa bạn mã bí mật.

Sự kiện: \`order_created\`, \`order_placed\`, \`order_status_updated\`, \`order_canceled\`, \`order_refunded\`, \`shipment_created\`, \`shipment_status_changed\`, \`shipment_delivered\`, \`product_created\`, \`product_updated\`, \`product_deleted\`, \`inventory_updated\`, \`product_back_in_stock\`, \`customer_created\`, \`customer_updated\`...

Nội dung có dạng \`{ "id", "event_id", "topic", "created_at", "data" }\`. Phần \`data\` khác nhau theo sự kiện, nên hãy coi đó là tín hiệu rồi gọi API để lấy dữ liệu mới nhất. Một sự kiện có thể tới hai lần: bỏ qua \`event_id\` đã xử lý.

Kiểm tra chữ ký trước khi tin nội dung. Header \`X-EverShop-Signature\` có dạng \`t=<giây>,v1=<hex>\`, với \`v1\` là HMAC-SHA256 của \`<t>.<nội dung thô>\`:

\`\`\`js
import { createHmac, timingSafeEqual } from 'node:crypto';

function valid(rawBody, header, secret) {
  const { t, v1 } = Object.fromEntries(header.split(',').map(p => p.split('=')));
  if (Math.abs(Date.now() / 1000 - t) > 300) return false; // quá 5 phút
  const mine = createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest();
  const theirs = Buffer.from(v1, 'hex');
  return mine.length === theirs.length && timingSafeEqual(mine, theirs);
}
\`\`\`
`;

export function openapi() {
  const base = `${getBaseUrl()}/api/v1`,
    paths = {};
  const wrong = description => ({
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } }
  });
  for (const o of OPERATIONS)
    (paths[o.path] ??= {})[o.method.toLowerCase()] = {
      operationId: o.id,
      tags: [o.tag],
      summary: o.summary,
      description: `${o.description ? `${o.description}\n\n` : ''}Quyền cần có: \`${o.scope}\``,
      ...(o.params ? { parameters: o.params } : {}),
      ...(o.body ? { requestBody: { required: true, content: { 'application/json': { schema: o.body } } } } : {}),
      responses: {
        200: {
          description: 'Thành công',
          content: { 'application/json': { schema: { type: 'object', properties: { data: o.returns } } } }
        },
        ...(o.method === 'GET' && !o.path.includes('{') ? {} : { 404: wrong('Không có') }),
        ...(o.path.includes('/{number}/') ? { 409: wrong('Đơn không ở trạng thái làm được việc này') } : {}),
        401: wrong('Khóa sai hoặc hết hạn'),
        403: wrong('Khóa thiếu quyền')
      }
    };
  return {
    openapi: '3.1.0',
    info: {
      title: `API ${getSettingSync('storeName', 'cửa hàng')}`,
      version: '1.0.0',
      description: INTRO.replace('BASE', base)
    },
    servers: [{ url: base }],
    security: [{ key: [] }],
    tags: [...new Set(OPERATIONS.map(o => o.tag))].map(name => ({ name })),
    paths,
    components: {
      securitySchemes: {
        key: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'vnk_...',
          description: `Khóa tạo trong Cài đặt, API cho đối tác. Các quyền:\n\n${Object.entries(SCOPES)
            .map(([k, v]) => `- \`${k}\`: ${v}`)
            .join('\n')}`
        }
      },
      schemas: SCHEMAS
    }
  };
}
