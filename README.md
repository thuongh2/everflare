<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo.svg" alt="Everflare" width="360">
  </picture>
</h1>

Cửa hàng EverShop cho Việt Nam, chạy trên Cloudflare Workers.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/thuongh2/everflare)

Bán hàng và bán gói thuê bao, thanh toán VietQR, payOS, VNPay, MoMo, ZaloPay, hóa đơn điện tử, thông báo Telegram và Zalo, workflow, trợ lý AI.

## Cần có trước khi bấm

1. **Tài khoản Cloudflare gói Workers Paid**, đã bật R2. Mã nguồn lớn hơn mức của gói miễn phí.
2. **Database Postgres.** Tạo tại [neon.com](https://neon.com), chọn vùng **Singapore**, bấm **Connect** rồi chép dòng `postgresql://...`.
3. **Tài khoản GitHub hoặc GitLab.** Cloudflare chép mã nguồn này thành một repository của bạn.

## Bấm nút, rồi điền ba ô

| Ô | Điền gì |
| --- | --- |
| `DATABASE_URL` | Dòng `postgresql://...` vừa chép |
| `ADMIN_EMAIL` | Email để vào trang quản trị |
| `ADMIN_PASSWORD` | Ít nhất 12 ký tự |

Phần còn lại để nguyên. Ô `SAMPLE_DATA` là `yes` thì cửa hàng mới có sẵn hàng mẫu để xem thử; muốn cửa hàng trống thì đổi thành `no`. Build mất khoảng 3 đến 6 phút. Xong thì mở địa chỉ `...workers.dev` mà Cloudflare đưa. Lần mở đầu tiên tạo các bảng trong database, sau đó vào `/admin` để đăng nhập. Điền sai ô nào, trang sẽ nói ô đó và chỗ sửa.

Khóa của cổng thanh toán, SMTP, Telegram... nhập trong trang quản trị, mục Cài đặt.

## Sau đó

- **Tên miền riêng:** trong Worker, Settings, Domains & Routes, thêm Custom Domain. Email và cổng thanh toán tự dùng tên miền đó từ lần khách mở đầu tiên. Rồi sửa `workers_dev` thành `false` trong `wrangler.jsonc` để đóng địa chỉ cũ.
- **Cập nhật:** đẩy thay đổi lên repository của bạn, Cloudflare tự build và đưa lên. Worker tự cập nhật bảng, nên hãy sao lưu database trước khi lên phiên bản mới.
- **Database không ở Singapore:** sửa `placement.region` trong `wrangler.jsonc` cho cùng vùng.
- **Trước khi mở bán:** đọc mục "Trước khi mở bán" trong [worker/README.md](worker/README.md).

## Chạy trên máy mình

```sh
docker compose up -d
```

Mở http://localhost:3000. Xem [extensions/vn-saas/README.md](extensions/vn-saas/README.md).

## Trang giới thiệu Everflare

Mã nằm ở `landing/`. Muốn nó làm trang chủ thì đặt `HOME_PAGE=everflare`: với Docker, ghi vào `.env` rồi chạy `docker compose up -d --build`; với Cloudflare, thêm biến này trong Worker, Settings, Variables. Deploy bằng `worker/deploy.mjs` (hai file `Deploy ban thu`, `Deploy ban that`) thì lấy theo `.env`. Bỏ trống thì trang chủ là cửa hàng.

## Giấy phép

GPL-3.0, theo [EverShop](https://github.com/evershopcommerce/evershop). Xem [LICENSE](LICENSE).

Everflare là dự án độc lập, dựa trên EverShop 2.4.0 và có chỉnh sửa; không thuộc và không được EverShop hay Cloudflare bảo trợ. Tên và logo của họ thuộc về chủ sở hữu tương ứng.
