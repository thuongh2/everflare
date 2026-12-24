# vn-saas: thuê bao, tổ chức và tuân thủ Việt Nam cho EverShop

Đã thử với EverShop 2.4.0, Node 22, PostgreSQL 16. Không sửa mã core.

## Cài đặt

1. Sao lưu database.
2. Giải nén vào `extensions/vn-saas` ở thư mục gốc của dự án.
3. Thêm vào `config/default.json`:

```json
{
  "system": { "extensions": [{ "name": "vn-saas", "resolve": "extensions/vn-saas", "enabled": true, "priority": 10 }] },
  "saas": { "graceDays": 7, "renewalLeadDays": 7, "orderRetentionYears": 10, "einvoiceMode": "draft" }
}
```

4. Đặt biến môi trường: `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `XINVOICE_APP_ID`, `XINVOICE_APP_SECRET`, `XINVOICE_SERIES`.
   Khi thử với mock: `XINVOICE_URL=http://localhost:4010`. Bỏ trống khóa thì phần đó tắt.
5. Chạy `npm run build` rồi `npm run start`. Migration tự chạy khi khởi động.
6. Đăng ký webhook trên payOS: `https://<tên miền>/api/saas/payos/webhook`.

Sau khi sửa mã trong `src`, chạy `npm run build` trong thư mục extension.
Chạy test: `npm test` (cần `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` có quyền tạo database; test tự tạo và xóa database riêng).

## Chạy bằng Docker

`docker compose up -d` ở thư mục gốc dự án. Cấu hình tùy chọn: chép `.env.docker.example` thành `.env`.
Sau khi sửa extension hoặc `docker/vn-saas/config.json`: `docker compose up -d --build`.

Muốn chạy trên Cloudflare Workers (Neon, R2, Durable Object): xem `worker/README.md`.

## Màn hình

Trong `/admin`, nhóm **SaaS**:

| Mục | Việc làm được |
|---|---|
| Plans | Tạo, sửa, ẩn gói; hạn mức, giá, VAT, dùng thử |
| Subscriptions | Khách, trạng thái, hóa đơn; ghi nhận chuyển khoản; xử lý tiền không khớp |
| Bán hàng → Hóa đơn điện tử | Nháp của đơn hàng và gói thuê bao đã thanh toán; xem, sửa người mua và thuế suất, bấm xuất |
| Tuân thủ | Việc phải khai báo, sự cố dữ liệu, nhật ký |
| Cài đặt → Pháp lý | Thông tin chủ quản, điều khoản, chính sách |
| Bán hàng → Yêu cầu khách hàng | Yêu cầu, khiếu nại khách gửi từ `/yeu-cau`, yêu cầu xóa dữ liệu |
| Bán hàng → Kho và giao hàng | Xác nhận, lấy hàng, đóng gói, bàn giao, đang giao, hàng hoàn, đối soát COD, tồn kho |
| Bán hàng → Workflow | Luồng tự động: sự kiện, điều kiện, chờ, việc cần làm; mẫu, chạy thử, lịch sử |
| Bán hàng → Thanh toán | Mọi giao dịch, khoản cần kiểm tra, hoàn tiền |
| Cài đặt → Thanh toán | payOS, VNPay, MoMo, ZaloPay, chuyển khoản, thời gian giữ hàng |
| Cài đặt → Hóa đơn điện tử | Khóa Xinvoice, ký hiệu, VAT |
| Cài đặt → Thông báo | Telegram, Zalo, email (SMTP), loại việc cần báo, thống kê |
| Cài đặt → Trợ lý AI | Mô hình, khóa, ai được dùng |
| Cài đặt → Kết nối AI | Cho Claude, Codex kết nối qua MCP; vai trò, khóa, duyệt việc, nhật ký |
| Cài đặt → Thuê bao và dữ liệu | Quy tắc tính tiền, thời hạn lưu tên trên đơn |
| Cài đặt → Nhân viên | Vai trò của từng quản trị viên |

Cho khách: `/pricing`, `/account/organization`, `/account/privacy`. Ngôn ngữ trang quản trị: Cài đặt → Cài đặt cửa hàng → Languages.

### Giao diện quản trị

Extension thay một số khối của EverShop bằng file cùng tên, không sửa code gốc. Kiểm tra lại các file này khi nâng cấp EverShop:

| File trong `src/pages/admin` | Thay cho |
|---|---|
| `all/admin.css` | Màu, chữ, menu, bố cục điện thoại. Đổi màu ở các biến đầu file |
| `all/Layout.jsx` | Khung trang, thêm menu trượt cho màn hình nhỏ |
| `all/Survey.jsx` | Bỏ nút "Góp ý" mở khảo sát của evershop.io |
| `dashboard/*` | Trang tổng quan: việc cần làm, doanh số, hàng sắp hết |
| `productGrid/PageHeading.jsx`, `orderEdit/PageHeading.jsx` | Tiêu đề trang |

Tên trạng thái đơn hàng nằm trong `config/default.json`, mục `oms`.

Giá trị lưu ở **Cài đặt** được ưu tiên hơn `.env`. Khóa được lưu trong bảng `setting` không mã hóa, giống khóa Stripe của EverShop, nên hãy bảo vệ database và bản sao lưu.

## Trợ lý AI

Lõi agent là [pi](https://github.com/earendil-works/pi) (`@earendil-works/pi-agent-core`, `pi-ai`). Extension chỉ viết công cụ, phân quyền và giao diện. Mã ở `src/services/ai`.

- **Cài đặt**: Cài đặt → Trợ lý AI, hoặc `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` trong `.env`. Mô hình phải biết gọi công cụ; bấm **Thử mô hình** để kiểm tra.
- **Nhân viên**: nút Trợ lý AI ở đầu mọi trang admin. Công cụ gọi API của chính cửa hàng bằng phiên đăng nhập của nhân viên, nên không vượt được vai trò của họ và mọi thay đổi đều có trong nhật ký.
- **Luôn hỏi trước**: thu tiền, hủy đơn, hoàn tiền, xuất hóa đơn điện tử, tạo mã giảm giá. Cũng hỏi khi một lần đổi quá 20 SKU, đổi giá quá 50%, và với mọi thay đổi sau khi trợ lý đã đọc ghi chú của khách trong cuộc trò chuyện đó. Câu hỏi do máy chủ viết từ dữ liệu thật, không phải do mô hình viết. Trợ lý không có công cụ xóa.
- **Khách mua**: tắt sẵn. Chỉ tìm giày, đọc trang thông tin, thêm vào giỏ, và xem đơn của chính khách đã đăng nhập. Có giới hạn tin nhắn theo trình duyệt, theo IP và theo ngày.
- **Dữ liệu gửi cho nhà cung cấp AI**: câu hỏi, tên khách trên đơn, dữ liệu đơn và hàng. Công cụ không gửi số điện thoại, email, địa chỉ nhà. Điều người dùng tự gõ vào chat thì vẫn được gửi.
- **Lưu trữ**: chat của khách 30 ngày, của nhân viên 180 ngày.

## Thanh toán

Cài ở **Cài đặt → Thanh toán**: nhập khóa, chọn dùng cho đơn hàng và/hoặc gói thuê bao, bấm **Thử khóa đã lưu**.

| Cổng | Thư viện | Nhận kết quả tại | Hoàn tiền |
|---|---|---|---|
| payOS | `@payos/node` (chính hãng) | bấm "Kết nối webhook payOS" | Tự chuyển trả, hệ thống ghi sổ |
| VNPay | `vnpay` (cộng đồng) | khai báo `<EVERSHOP_HOME_URL>/api/saas/pay/ipn/vnpay` với VNPay | Qua API, toàn phần và một phần |
| MoMo | `momo-payment` (cộng đồng) | tự gửi kèm mỗi giao dịch | Qua API |
| ZaloPay | `@longdoo/node-payment-gateway` (cộng đồng) | tự gửi kèm mỗi giao dịch | Qua API |

- Tiền chỉ được ghi nhận theo tin có chữ ký của cổng, hoặc theo kết quả hỏi thẳng cổng. Trình duyệt quay về không quyết định gì.
- Mất tin báo: cron `vnPayments` hỏi lại cổng mỗi phút. Vì vậy sandbox vẫn chạy được trên `localhost`, trừ khi cổng chặn IP.
- Trang `/payment/<mã đơn>`: khách trả lại, đổi cổng, hoặc xem số tài khoản.
- Đơn online chưa trả tiền tự hủy sau `payHoldMinutes` phút và trả hàng về kho, nhưng chỉ khi mọi link đã kết thúc.
- Xác nhận tay: mở đơn, bấm **Xác nhận đã nhận tiền**, chọn phương thức. Hệ thống hỏi cổng trước; tin của cổng đến sau được ghép vào khoản đã xác nhận, không tính hai lần.
- Sai số tiền, đơn đã hủy, trả hai lần: vào **Khoản tiền cần kiểm tra**.
- VNPay chạy thật cần hai địa chỉ (thanh toán, tra cứu và hoàn tiền) do VNPay cấp.

Thử không cần tài khoản: chạy `node extensions/vn-saas/tests/pay-gateways.mjs` rồi đặt `PAYOS_URL`, `MOMO_URL`, `ZALOPAY_URL`, `VNPAY_PAY_URL`, `VNPAY_API_URL` trỏ tới cổng 4300 (khóa thử nằm đầu file). Không đặt các biến này khi chạy thật.

## Kết nối Claude, Codex (MCP)

Bật ở **Cài đặt → Kết nối AI** (mặc định tắt). Địa chỉ: `<EVERSHOP_HOME_URL>/api/mcp`.

```bash
# Đăng nhập qua trình duyệt
claude mcp add --transport http cua-hang http://localhost:3000/api/mcp && claude mcp login cua-hang
codex mcp add cua-hang --url http://localhost:3000/api/mcp                    # tự mở trình duyệt
# Hoặc dùng khóa tạo trong trang cài đặt
claude mcp add --transport http cua-hang http://localhost:3000/api/mcp --header "Authorization: Bearer evk_..."
```

Máy chủ của cửa hàng phải ra được internet: Claude và Codex đăng ký bằng một địa chỉ trên `claude.ai` và `chatgpt.com`, cửa hàng tải địa chỉ đó về để kiểm tra.
Claude trên web và điện thoại cần `EVERSHOP_HOME_URL` là tên miền công khai có `https://`.

| Vai trò | AI được làm gì |
|---|---|
| Chỉ xem | Doanh số, đơn, sản phẩm, mã giảm giá, hóa đơn điện tử |
| Chăm sóc khách hàng | Như trên, và giao đơn cho hãng vận chuyển |
| Kế toán | Như Chỉ xem, và xin duyệt để ghi nhận tiền, hoàn tiền, xuất hóa đơn |
| Toàn quyền | Mọi công cụ |

- Quyền thật là phần chung giữa vai trò của kết nối và quyền hiện tại của người tạo. Người đó bị hạ quyền hoặc khóa tài khoản thì kết nối mất quyền ngay.
- Ghi nhận tiền, hủy đơn, hoàn tiền, xuất hóa đơn và thay đổi rất lớn luôn chờ người bấm duyệt trong trang quản trị; yêu cầu tự hủy sau 24 giờ.
- Khóa chỉ lưu dạng băm. Mỗi kết nối tối đa 120 lần gọi mỗi phút. Mọi lần gọi đều có nhật ký.
- Thư viện: `@modelcontextprotocol/server` (giao thức) và `oidc-provider` (OAuth 2.1, PKCE).

## Thông báo Telegram và Zalo

Cài ở **Cài đặt → Thông báo**, hoặc `TELEGRAM_BOT_TOKEN`, `ZALO_BOT_TOKEN` trong `.env`. Mã ở `src/services/notify`.

- Database tự ghi lại sự kiện bằng trigger (`Version-1.0.4.js`), nên thay đổi từ admin, API hay tác vụ nền đều được báo. Lỗi ở phần này không làm hỏng đơn hàng.
- Tác vụ `vnNotify` chạy mỗi 10 giây. Khi dịch vụ bận hoặc mất mạng, tin được gửi lại sau 1, 5, 30 và 120 phút rồi mới tính là lỗi. Sự kiện cũ hơn 24 giờ không gửi nữa.
- Tin đơn hàng gửi đi gồm số đơn, tên khách, tổng tiền, hàng đã mua, ghi chú và liên kết. Không gửi số điện thoại, email, địa chỉ, trừ khi khách tự viết trong ghi chú hoặc tin nhắn.
- Nội dung tin được xóa sau 30 ngày, số đếm giữ khoảng 1 năm.
- Thêm loại thông báo: thêm dòng trong trigger và một mục trong `events.js`.

## Workflow

Mở **Bán hàng → Workflow**. Chỉ vai trò Chủ cửa hàng xem và sửa được. Một luồng gồm: bắt đầu khi có sự kiện (hoặc theo lịch), rồi các bước điều kiện (nhánh đúng, nhánh sai), chờ và việc cần làm. Nên bắt đầu từ mẫu, bấm **Chạy thử** (không gửi hay thay đổi gì), rồi **Bật**.

- **Hàng đợi**: `pg-boss`, lưu trong Postgres (schema `flowq`). Khởi động lại app không mất luồng đang chờ. Không cần Redis.
- **Bước lỗi** được thử lại 3 lần, sau 30 giây, 2 phút và 8 phút, rồi báo lỗi trong lịch sử. Lịch sử lưu 90 ngày.
- **Chống lặp**: một luồng chạy tối đa 5 lần mỗi giờ cho cùng một đơn hoặc sản phẩm.
- **Quyền**: việc cần làm chạy dưới tên người bật luồng và được ghi vào nhật ký.
- **Không có** bước thu tiền, hoàn tiền và xuất hóa đơn điện tử. Các việc này vẫn do người bấm.
- **Email** cần SMTP ở Cài đặt → Thông báo (hoặc `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`). Khi SMTP được cài, email sẵn có của EverShop như xác nhận đơn cũng bắt đầu được gửi.
- **Webhook** ký theo chuẩn [Standard Webhooks](https://www.standardwebhooks.com). Bên nhận dùng thư viện `standardwebhooks` với khóa ở cuối trang Workflow.
- **Trợ lý AI** soạn được bản nháp từ mô tả, luồng nháp luôn ở trạng thái tắt.

Thêm sự kiện ở `src/services/flow/catalog.js`, thêm việc cần làm ở `src/services/flow/actions.js`.

## Kho và giao hàng

- Mỗi đơn đi từng bước: chờ xác nhận → lấy hàng → đóng gói → bàn giao → đang giao → đã giao, hoặc hoàn về kho. Hai người cùng bấm một đơn thì người sau được báo đơn đã đổi bước.
- Đơn COD cần người xác nhận. Đơn chờ tiền không đi tiếp được. Mẫu workflow "Đơn đã trả tiền: tự xác nhận" lo phần còn lại.
- Nhật ký tồn kho ghi mọi thay đổi số lượng, kể cả khi sửa ở trang sản phẩm. Hàng hoàn chỉ cộng lại một lần.
- Khách theo dõi đơn ở `/don-hang/<mã đơn>`. Ai có link đều xem được, nên trang không hiện tên, số điện thoại hay địa chỉ.
- Vai trò **Kho** xem được như người xem, và chỉ sửa được phần kho và giao hàng.
- Chưa nối API của GHN, GHTK hay đơn vị nào khác. Hiện nhập mã vận đơn bằng tay và tự bấm trạng thái.
- `VN_DEMO=true` bật cổng thanh toán giả và "Giao hàng thử" để tập. Đừng đặt biến này ở cửa hàng thật.

## Tuân thủ pháp luật Việt Nam

Đối chiếu tháng 12/2026. Đây là công cụ hỗ trợ, không phải tư vấn pháp lý.

| Quy định | App làm gì |
|---|---|
| Luật Thương mại điện tử 122/2025, Nghị định 248/2026 | Thông tin chủ quản ở chân trang, 7 chính sách có phiên bản, khách phải tự đánh dấu đồng ý trước khi mở tài khoản và đặt hàng (máy chủ kiểm tra lại), trang khiếu nại `/yeu-cau`, đường dẫn xác nhận online.gov.vn |
| Luật Bảo vệ dữ liệu cá nhân 91/2025, Nghị định 356/2025 (thay Nghị định 13/2023) | Đồng ý riêng từng mục đích, lưu bằng chứng, yêu cầu có hạn 2 ngày làm việc và 10, 15, 20 ngày, sổ sự cố 72 giờ, bản kê xử lý dữ liệu, chỉ bật Google Analytics khi khách đồng ý |
| Luật An ninh mạng 116/2025, Nghị định 333/2026 (thay Nghị định 53/2022) | Nhật ký đăng nhập có IP, cổng nguồn, giữ từ 12 tháng, không sửa, không xóa trước hạn, xuất CSV |
| Nghị định 91/2020 | Email quảng cáo của workflow: chỉ gửi khi đã đồng ý, nhãn [QC], tên và liên hệ người gửi, tối đa 3 thư trong 24 giờ, từ chối bằng một lần bấm |
| Nghị định 147/2024 (sửa bởi 116/2026) | Áp dụng cho mạng xã hội, trang tin tổng hợp. Cửa hàng chỉ bán hàng của mình thì không cần giấy phép này. Mở diễn đàn hoặc livestream thì phải xem lại |

- Hộp đồng ý chỉ xuất hiện sau khi công bố cả **Điều khoản mua bán** và **Chính sách bảo mật**. Chưa công bố thì đặt hàng vẫn như cũ.
- **IP sau proxy**: đặt `TRUST_PROXY_HOPS` bằng số proxy phía trước (mặc định 1, đi thẳng thì đặt 0) và cho proxy gửi cổng của khách: nginx `proxy_set_header X-Client-Port $remote_port;`. Thiếu dòng này thì cổng nguồn để trống.
- **Mã theo dõi tự dán** (Facebook Pixel, Google Tag Manager trong phần script của cửa hàng) không đi qua câu hỏi đồng ý. Đừng thêm khi chưa có cách hỏi.
- Hạn "ngày làm việc" bỏ qua thứ bảy, chủ nhật, chưa trừ ngày lễ, nên chỉ có thể sớm hơn hạn thật.
- Ngoài phạm vi app: nơi đặt máy chủ, mã hóa ổ đĩa, sao lưu, hồ sơ gửi cơ quan nhà nước, hợp đồng với bên xử lý dữ liệu.

## Đăng nhập Google và Facebook

Cài ở **Cài đặt → Đăng nhập Google và Facebook**, hoặc `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET` trong `.env`. Chỉ dành cho khách mua, không dùng cho trang quản trị.

- Giao thức do thư viện [openid-client](https://github.com/panva/openid-client) xử lý; tạo tài khoản và phiên đăng nhập do EverShop. Mã nối ở `src/services/social.js`.
- Địa chỉ trả về: `<EVERSHOP_HOME_URL>/oauth/google/callback` và `/oauth/facebook/callback`. Phải trùng từng ký tự với địa chỉ khai báo bên Google, Facebook.
- Email đã có tài khoản thì không tự nối, vì EverShop không kiểm tra email lúc đăng ký. Khách đăng nhập cách cũ một lần, sau đó hai bên được nối.
- Phiên bản Graph API của Facebook nằm ở hằng `GRAPH`. Mỗi phiên bản dùng được khoảng hai năm.

## Trang bán cloud mẫu (`/cloud`)

Trang này của một công ty không có thật, nên mặc định đóng (404). Đặt `VN_CLOUD_PAGE=true` cho dịch vụ `app` để mở.

Chạy một lần để nút đặt hàng hoạt động: `docker compose exec app node sample-cloud.mjs`. Lệnh này thêm 36 mặt hàng ẩn, không cần giao, vào cửa hàng.

- Tên, giá và liên hệ nằm trong `src/ui/cloudDemo.js`. Sửa xong thì chạy `docker compose up -d --build` rồi chạy lại lệnh trên để giỏ hàng tính theo giá mới. Sửa giá trong admin chỉ đổi giá ở giỏ hàng, không đổi giá trên trang.
- Đơn dùng giỏ hàng và thanh toán của EverShop. Hệ điều hành và tên miền khách chọn nằm trong ghi chú của đơn.
- Chưa có: kiểm tra tên miền còn trống, tự tạo máy chủ, tự gia hạn.

## Vòng đời thuê bao

| Trạng thái | Quyền dùng | Chuyển tiếp |
|---|---|---|
| `incomplete` | Không | Trả tiền lần đầu thành `active`; quá 3 ngày thì `canceled` |
| `trialing` | Có, không cho vượt hạn mức | Hết thử thì sang kỳ trả tiền |
| `active` | Có | Hóa đơn kỳ sau tạo trước 7 ngày |
| `past_due` | Có, trong 7 ngày ân hạn | Trả tiền thành `active`; hết ân hạn thì `canceled` |
| `canceled` | Không | Đăng ký lại |

- Khách tự trả từng kỳ bằng QR. Hệ thống không tự trừ tiền.
- Giá là VND trước VAT. Người đang thuê giữ giá cũ; thay đổi quyền lợi của gói áp dụng ngay cho mọi người.
- Nâng cấp cùng chu kỳ: trả phần chênh lệch rồi có hiệu lực ngay. Hạ cấp hoặc đổi chu kỳ: từ kỳ sau.
- Mỗi tổ chức chỉ được dùng thử một lần.

## API (tiền tố `/api`)

Khách hàng dùng phiên đăng nhập hoặc `Authorization: Bearer`. Yêu cầu ghi phải có `Content-Type: application/json`.

| Việc | Đường dẫn |
|---|---|
| Xem gói | `GET /saas/plans` |
| Tổ chức | `GET, POST /saas/organizations`, `PUT /saas/organizations/:org` |
| Thành viên | `GET .../members`, `PATCH, DELETE .../members/:member` |
| Mời | `POST .../invites` (trả về `token` để bạn gửi), `POST /saas/invites/accept` |
| Khóa API | `GET, POST .../api-keys`, `DELETE .../api-keys/:key` |
| Thuê bao | `GET, POST, PATCH .../subscription` với `{"plan":"pro"}`, `POST .../subscription/cancel`, `/resume`, `/pay-now` (trả tiền ngay khi đang dùng thử, vẫn giữ ngày dùng thử) |
| Hóa đơn | `GET .../invoices`, `POST .../invoices/:invoice/pay` với `method`: `payos`, `vnpay`, `momo`, `zalopay` |
| Dữ liệu cá nhân | `GET, POST /privacy/consents`, `GET /privacy/export`, `POST, DELETE /privacy/deletion` |

Ứng dụng SaaS của bạn gọi từ máy chủ với header `x-saas-key`:

```bash
curl $URL/api/saas/entitlements -H "x-saas-key: $KEY"
curl $URL/api/saas/usage -H "x-saas-key: $KEY" -H 'content-type: application/json' \
  -d '{"feature":"api_calls","quantity":1,"idempotencyKey":"request-123"}'
```

Quản trị viên:

| Việc | Đường dẫn |
|---|---|
| Tạo hoặc sửa gói | `PUT /saas/admin/plans` |
| Ghi nhận chuyển khoản | `POST /saas/admin/invoices/:invoice/payments` với `method`, `amount`, `reference`, `paidAt`, `note` |
| Tiền cần kiểm tra | `GET /saas/admin/payments/review` |
| Hóa đơn điện tử | `GET, POST /saas/admin/einvoices`, `GET, PUT /saas/admin/einvoices/:id`, `POST .../:id/issue`, `POST .../:id/skip` |
| Yêu cầu xóa dữ liệu | `GET /saas/admin/deletions`, `POST /saas/admin/deletions/:id/process` |
| Phân quyền | `GET, POST /saas/admin/users`, `PUT .../:id/role`, `PUT .../:id/active`, `POST .../:id/link`, `POST /saas/admin/roles`, `DELETE /saas/admin/roles/:key` |
| Nhật ký | `GET /saas/admin/audit` |

Ví dụ gói:

```json
{ "code": "pro", "name": "Gói Pro", "price": 500000, "interval": "month", "trialDays": 14, "vatRate": "10%",
  "features": [
    { "key": "seats", "type": "limit", "limit": 5 },
    { "key": "export", "type": "boolean" },
    { "key": "api_calls", "type": "metered", "limit": 10000, "overageUnitPrice": 20 } ] }
```

`vatRate` là ví dụ: dùng thuế suất kế toán của bạn xác nhận. Bỏ `overageUnitPrice` thì hệ thống chặn khi hết hạn mức. `seats` được tự kiểm tra khi mời thành viên; các `limit` khác do ứng dụng của bạn kiểm tra.

## API cho đối tác

Tạo khóa ở Cài đặt → API cho đối tác (chỉ chủ cửa hàng). Khóa hiện một lần, có hạn và chỉ làm được những quyền đã chọn.

- Tài liệu cho lập trình viên: `/docs/api`
- Bản máy đọc được: `/api/v1/openapi.json`, nhập thẳng vào Postman được

```bash
curl https://ten-mien/api/v1/orders?step=confirm -H "Authorization: Bearer vnk_..."
```

API xem và sửa sản phẩm, tồn kho, đơn hàng, giao hàng, và xem khách hàng. Chưa có tạo sản phẩm mới, tạo đơn mới và hoàn tiền. Thêm một API: khai báo ở `src/services/api/operations.js`, tài liệu tự cập nhật theo.
Trình xem tài liệu (Scalar) tải từ jsDelivr, có kiểm tra vân tay tệp.

## Mỗi khách một cửa hàng riêng

```bash
ADMIN_PASSWORD='...' node extensions/vn-saas/scripts/create-tenant.mjs alpha admin@alpha.vn https://alpha.example.vn 3101
node --env-file=tenants/alpha.env packages/evershop/dist/bin/start/index.js   # hoặc node_modules/@evershop/evershop/dist/...
```

Script tạo database, quản trị viên và khóa bí mật riêng. Khi chạy thật, đặt mỗi tenant trong container riêng: thư mục `media` là chung nếu chạy cùng một thư mục. `cookieSecret` trong config cũng nên khác nhau.

## Nhân viên và phân quyền

Cài đặt → Nhân viên. Chủ cửa hàng thêm nhân viên, gửi link (dùng một lần, 3 ngày) để họ tự đặt mật khẩu, khóa tài khoản và tạo vai trò riêng bằng cách tích từng quyền.

- Quyền nằm ở `src/services/access.js`: mỗi quyền mở trang nào, API nào. Trang hay API không có trong danh sách thì chỉ chủ cửa hàng dùng được.
- Dữ liệu GraphQL được chặn ở `src/services/guardData.js`. Thứ không được xem trả về rỗng.
- Cài đặt, khóa thanh toán, nhân viên, khóa API, webhook, workflow, nhập dữ liệu và tuân thủ luôn chỉ dành cho chủ cửa hàng.
- Tài khoản tạo bằng `user:create` là "Chỉ xem", trừ tài khoản đầu tiên.

## Giới hạn cần biết

- Người chỉ có quyền xem vẫn thấy nút Lưu trên vài trang của EverShop; bấm vào thì máy chủ từ chối.
- Nháp chỉ nằm trong cửa hàng, chưa gửi đi đâu cho đến khi có người bấm xuất. `einvoiceMode: "issue"` bỏ qua bước duyệt và phát hành hóa đơn thật ngay.
- Giá đơn hàng được coi là đã gồm VAT. Thuế suất lấy từ nhóm thuế của sản phẩm, nếu không có thì từ `orderVatRate`, nếu vẫn trống thì phải chọn trên nháp.
- Đơn hoàn tiền sau khi đã xuất cần hóa đơn điều chỉnh hoặc thay thế, làm trên Xinvoice.
- Trạng thái `needs_review`: không rõ Xinvoice đã tạo hóa đơn hay chưa. Kiểm tra trên Xinvoice trước khi gọi `retry`.
- Khi xóa dữ liệu khách, đơn chưa quá `orderRetentionYears` vẫn giữ tên và địa chỉ, cron sẽ xóa khi hết hạn. Chưa xóa trong nhật ký webhook, tệp đã nhập, bản sao lưu và hệ thống bên ngoài.

## Demo bán phần mềm theo gói

`docker compose -f docker-compose.kip.yml up -d --build` mở cửa hàng mẫu Kíp ở http://localhost:3002, có cả một phần mềm nhỏ đọc giới hạn của gói. Xem `themes/kip/README.md`.
Trong admin, "Các gói", mỗi tính năng có ô "Tên khách nhìn thấy"; tên đó hiện ở bảng giá và trang gói của khách.
