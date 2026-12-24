# Chạy cửa hàng trên Cloudflare Workers

Cùng một mã nguồn, hai cách chạy. Thư mục này chỉ đọc bản build có sẵn và không sửa gì trong đó.

| Phần | Máy chủ (Docker, như hiện nay) | Cloudflare |
|---|---|---|
| Trang và API | `evershop start` | Worker (Express chạy qua `node:http`) |
| Database | Postgres, một pool 20 kết nối | Neon qua Hyperdrive; mỗi request mở kết nối riêng, pool thật nằm ở Hyperdrive |
| Sự kiện (email, webhook) | Tiến trình con, `LISTEN new_event` | Durable Object `Backstage`, được gọi sau mỗi thay đổi |
| Lịch chạy | Tiến trình con, `node-cron`, hỏi mỗi 10 giây đến 1 phút | `Backstage` ngủ tới đúng hạn gần nhất (alarm); Cron Trigger mỗi giờ chỉ kiểm tra báo thức còn đó |
| File tải lên | Thư mục `media/` | R2 |
| Đổi cỡ ảnh | `sharp` | Cloudflare Images |
| Giới hạn truy cập | Bộ nhớ | Rate Limiting; đăng nhập đếm trong Durable Object |

Cần gói **Workers Paid**. Gói Free chỉ cho 10 ms CPU mỗi request, không đủ để dựng trang.

## Nút Deploy to Cloudflare

Xem `README.md` ở thư mục gốc. Worker tự làm phần còn lại khi mở lần đầu: tạo bảng, tạo tài khoản quản trị, tạo khóa. Có phiên bản mới thì nó cập nhật bảng ở lần mở kế tiếp.

## Nút trên máy Mac

**Trên máy Mac:** bấm đúp `Deploy ban thu.command` (bản thử) hoặc `Deploy ban that.command` (bản thật) ở thư mục gốc. Máy cần có Docker Desktop đang chạy và Node.js 22. Trên hệ khác: `cd worker && node deploy.mjs staging` hoặc `production`.

Chuẩn bị trước, chỉ một lần:
1. Tài khoản Cloudflare có gói Workers Paid, đã bật R2, đã mở mục Workers & Pages một lần.
2. Hai database Neon ở Singapore, một cho bản thử, một cho bản thật. Chép sẵn địa chỉ kết nối.
3. Riêng bản thật: tên miền đã nằm trong tài khoản Cloudflare.

Lần đầu nút sẽ mở trình duyệt để đăng nhập Cloudflare, rồi hỏi địa chỉ database, tên miền (bản thật) và tài khoản quản trị. Lần sau bản thử không hỏi gì, bản thật chỉ hỏi xác nhận. Nút tự làm:

- build, tạo hoặc cập nhật bảng, tạo R2, Hyperdrive và khóa bí mật nếu còn thiếu;
- sao lưu database của bản thật vào `worker/backups/` trước khi cập nhật (bản sao có dữ liệu khách, giữ kín);
- đưa lên, rồi mở thử trang chủ, trang quản trị và `/healthz`. Bản mới lỗi thì quay lại bản trước. Database không quay lại theo.

Câu trả lời được lưu trong `worker/.deploy/`, trong đó có địa chỉ database kèm mật khẩu. Thư mục này không vào git, chỉ tài khoản của bạn trên máy đọc được. Muốn nhập lại thì xóa file trong đó.

**Chạy từ GitHub Actions (tùy chọn):** chép `worker/github-deploy.yml` vào `.github/workflows/deploy.yml` trong repository của bạn. Trong Settings, Environments, tạo `staging` và `production`. Mỗi cái có secret `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`; `production` thêm variable `STORE_DOMAIN`. Muốn trang chủ là trang giới thiệu Everflare thì thêm variable `HOME_PAGE` là `everflare`. Rồi vào Actions, Deploy, **Run workflow**. Cách này không tải bản sao lưu về, nên dựa vào lịch sử của Neon. Token tạo từ mẫu "Edit Cloudflare Workers", thêm hai quyền: Account, Hyperdrive, Edit và Zone, Zone, Read. Nên bật Required reviewers cho `production`.

Phần dưới là cách làm tay từng bước, chỉ cần khi nút gặp trục trặc.

## Làm tay: đưa lên lần đầu

Làm bản thử (`staging`) trước, xem ổn rồi mới làm bản thật. Hai bản dùng chung mã nguồn, mỗi bản có database, ảnh và khóa riêng.

1. **Build bản máy chủ, rồi lấy nó ra** (ở thư mục gốc, sau đó vào `worker/`):
   ```sh
   docker compose build
   cd worker && npm install && npm run app      # image khác: npm run app -- <tên image>
   npm run build && npm run check
   ```
2. **Tạo bảng trên Neon.** Chọn vùng Singapore. Dùng địa chỉ trực tiếp, loại không có `-pooler`. Lệnh đầu chỉ chuẩn bị database rồi thoát:
   ```sh
   docker run --rm -e SETUP_ONLY=true -e DB_HOST=<host> -e DB_PORT=5432 -e DB_USER=<user> -e DB_PASSWORD=<mật khẩu> \
     -e DB_NAME=<database> -e DB_SSLMODE=require -e ADMIN_EMAIL=<email> -e ADMIN_PASSWORD=<mật khẩu admin> evershop-vn-saas:local
   DATABASE_URL="<địa chỉ trực tiếp>" node scripts/prepare-db.mjs
   ```
   Đã có dữ liệu cũ thì dùng `pg_dump` và `pg_restore` chuyển sang Neon trước, rồi vẫn chạy hai lệnh trên.
3. **Tạo tài nguyên.** Bản thử thêm `-staging` vào tên:
   ```sh
   npx wrangler login
   npx wrangler r2 bucket create evershop-media-staging
   npx wrangler hyperdrive create evershop-staging --connection-string="<địa chỉ trực tiếp>" --caching-disabled
   ```
   Phải tắt cache của Hyperdrive, nếu không giỏ hàng và tồn kho có thể hiện số cũ.
4. **Điền `wrangler.jsonc`:** mã Hyperdrive và địa chỉ. Bản thật cần thêm tên miền trong `routes`, và tên miền đó phải nằm trong tài khoản Cloudflare của bạn.
5. **Đưa lên:**
   ```sh
   npm run staging:first      # bản thử
   npm run deploy:first       # bản thật
   ```
   Lệnh này kiểm tra cấu hình, tạo khóa bí mật mới và gửi khóa lên cùng lúc với mã nguồn. Còn giá trị mẫu thì nó dừng. Xong thì cất `.secrets.json` vào trình quản lý mật khẩu rồi xóa file. Làm bản kế tiếp cũng phải xóa file này trước, vì mỗi bản cần khóa riêng.
6. Đã có ảnh từ bản máy chủ: `R2_BUCKET=<tên bucket> node scripts/media-to-r2.mjs ../media --remote`.

Khóa Google, Telegram, cổng thanh toán, SMTP... nhập trong Cài đặt như bình thường.

**Những lần sau:** làm lại bước 1. Có migration mới thì chạy lại lệnh `SETUP_ONLY`. Rồi `npm run staging`, xem thử, và `npm run deploy`. Đừng chạy lại lệnh `:first`: khóa mới làm mọi người bị đăng xuất.

**Quay lại bản trước:** `npx wrangler rollback`. Lệnh này không hoàn tác database.

## Trước khi mở bán

- **Cổng nguồn trong nhật ký đăng nhập.** Trên Cloudflare: Rules, Transform Rules, Modify Request Header, áp dụng cho mọi request, chọn Set dynamic, tên `X-Client-Port`, giá trị `to_string(cf.edge.client_port)`. Rồi đặt `CLIENT_PORT_RULE` thành `on` và deploy lại. Chưa có rule thì để `off`, vì khách tự ghi được header này.
- **Cảnh báo.** `npx wrangler secret put ALERT_URL`. Nhận mọi địa chỉ webhook đọc JSON có `text` (Slack, Telegram) hoặc `content` (Discord). Telegram: `https://api.telegram.org/bot<token>/sendMessage?chat_id=<id>`. Việc chạy nền lỗi 4 lần liên tiếp, hoặc việc hằng ngày lỗi một lần, sẽ gửi một tin; chạy lại được thì gửi tin nữa.
- **Giám sát từ ngoài.** Cho UptimeRobot hoặc dịch vụ tương tự gọi `/healthz` mỗi 5 phút. Trả 200 khi database trả lời và việc chạy nền bình thường, ngược lại 503. Mỗi lần gọi đánh thức Neon, nên gọi dày sẽ tốn thêm giờ máy của Neon.
- **Sao lưu.** Trong Neon, tăng thời gian giữ lịch sử lên mức cao nhất của gói. Mỗi tuần tải thêm một bản về nơi khác: `docker run --rm postgres:<phiên bản như Neon> pg_dump "<địa chỉ trực tiếp>" -Fc > cua-hang.dump`. Ảnh trong R2 chép bằng `rclone`.
- **Webhook của cổng thanh toán.** Nếu bật Bot Fight Mode hoặc luật WAF, cho qua `/api/saas/payos/webhook` và `/api/saas/pay/`.
- **Đo trên bản thử:** bộ nhớ và CPU ở Workers, Metrics; lỗi `Exceeded Memory` hoặc `Script startup exceeded` ở `npx wrangler tail --env staging`. Trên máy thử, 30 người tải cùng lúc dùng khoảng 106 MB, giới hạn là 128 MB.
- **Dữ liệu khách nằm ngoài Việt Nam** (Neon ở Singapore). Hỏi luật sư về hồ sơ chuyển dữ liệu cá nhân xuyên biên giới.

## Lớp bảo vệ của Worker (`src/edge.mjs`)

- Thiếu một trong 7 khóa thì Worker tự tạo khóa ngẫu nhiên và giữ trong Durable Object, thay vì dùng khóa mặc định có sẵn trong mã nguồn EverShop. Khóa đặt bằng secret được ưu tiên. Xóa Worker là mất khóa, mọi người phải đăng nhập lại.
- IP khách chỉ lấy từ `CF-Connecting-IP`. `X-Forwarded-For` do khách gửi bị bỏ.
- Cookie có `Secure` và `SameSite=Lax`. HTTP chuyển sang HTTPS. Có HSTS, chống nhúng trang và chống đoán kiểu file.
- `/images` chỉ tạo 21 cỡ có sẵn, vì Cloudflare tính tiền theo số cỡ ảnh. Ảnh chưa có trong bộ nhớ đệm bị giới hạn 300 lần mỗi phút cho một IP.
- `npm test` kiểm tra phần này.

## Thử trên máy mình

Tạo `.dev.vars` có các khóa như trong `scripts/secrets.mjs` và `EVERSHOP_HOME_URL=http://localhost:8787`, rồi:

```sh
export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=postgres://postgres:postgres@localhost:5432/postgres
npx wrangler dev --test-scheduled
curl "localhost:8787/cdn-cgi/handler/scheduled?cron=0+*+*+*+*"     # đánh thức lần đầu
```

Đừng để bản máy chủ và Worker cùng phục vụ một database lâu dài: cả hai đều chạy lịch và gửi email. Worker cũng không biết những gì được ghi thẳng vào database từ bên ngoài, cho tới lần thức kế tiếp (muộn nhất là một ngày).

## Khi nào nó thức

Sau mỗi lần làm việc, `Backstage` hỏi database hạn gần nhất rồi ngủ tới lúc đó. Request nào có ghi dữ liệu đáng chú ý thì đánh thức nó sau 1 giây. Giỏ hàng, phiên đăng nhập và lượt xem trang không đánh thức.

| Việc | Thức khi |
|---|---|
| Email, webhook, thông báo, Workflow | Ngay sau thay đổi; bước chờ thì đúng giờ hẹn |
| Hỏi lại cổng thanh toán, hoàn tiền | Sau 5 phút, rồi thưa dần tới 12 giờ một lần (`POLL_MINUTES`) |
| Trả hàng của đơn không thanh toán | Khi hết thời gian giữ hàng |
| Hóa đơn điện tử | Ngay; hỏi kết quả thì thưa dần |
| Thuê bao, công nợ, nhắc hạn pháp lý | Đúng ngày giờ đến hạn |
| Dọn dữ liệu cũ, gợi ý sản phẩm | Một lần mỗi ngày, gộp chung |

Việc đến hạn mà chưa làm được thì thử lại sau 5 giây, 30 giây, 2, 5, 15 phút, rồi mỗi giờ. Mỗi lần ngủ có một dòng log `Backstage sleeps until ... (lý do)`; xem bằng `npx wrangler tail`.

## Khác với bản máy chủ

- Việc có hạn chạy đúng hạn, không hỏi đều đặn. Xem phần dưới.
- Không nhập được sản phẩm bằng CSV, vì việc này cần luồng riêng. Hãy nhập bằng bản máy chủ nối vào cùng database.
- Mẫu email được biên dịch lúc build. Sửa mẫu thì build lại.
- Cài đặt vừa lưu có thể mất tới 5 giây mới tới mọi nơi.
- Không gửi email qua cổng 25, dùng 465 hoặc 587.
- Các lệnh `theme:*`, `extension:*`, `seed` chỉ chạy ở bản máy chủ.

## Bên trong

- `build.mjs` liệt kê mọi route, middleware, subscriber, lịch và GraphQL rồi đóng gói. Bản máy chủ tìm chúng bằng cách đọc thư mục, còn Worker không có ổ đĩa.
- `src/shims/` là những phần thay thế: pool, file, config, Ajv và Handlebars (Worker cấm tạo hàm từ chuỗi), giới hạn truy cập.
- `src/shims/connection.mjs` giữ request sống tới khi mọi truy vấn xong. EverShop ghi một số sự kiện mà không chờ; thiếu phần này thì sự kiện mất mà không báo lỗi.
