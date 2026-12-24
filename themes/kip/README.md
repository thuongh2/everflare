# Kíp: demo bán một phần mềm theo gói

Kíp là phần mềm xếp ca cho quán ăn và quán cà phê. Thương hiệu, giao diện và dữ liệu đều được tạo riêng cho bản demo này.

## Chạy

```bash
docker compose -f docker-compose.kip.yml up -d --build
```

| Nơi | Địa chỉ | Đăng nhập |
| --- | --- | --- |
| Cửa hàng | http://localhost:3002 | `khach@kip.example` / `kipdemo123` (đang dùng thử) |
| Admin | http://localhost:3002/admin | `demo@kip.example` / `kipdemo123` |
| Hộp thư thử | http://localhost:8026 | không cần |

Bản demo có cơ sở dữ liệu riêng, không đụng tới cửa hàng chính hay demo NẾP. Đổi cổng bằng `KIP_PORT` và `KIP_MAIL_PORT`.
Muốn làm lại từ đầu: `docker compose -f docker-compose.kip.yml down -v` (xóa toàn bộ dữ liệu của riêng bản demo).

## Đi hết một vòng

1. Trang chủ: bấm thử bảng ca, rồi bấm "Dùng thử 14 ngày".
2. Tạo tài khoản, đặt tên quán. Gói bắt đầu dùng thử ngay, chưa phải trả tiền.
3. "Mở bảng ca": thêm nhân viên, xếp ca, tải bảng công.
4. Trang "Gói và thành viên": bấm "Trả tiền ngay, giữ ngày dùng thử", chọn cổng thanh toán giả lập, thử cả thất bại lẫn thành công.
5. Đổi sang "Nhiều quán": trả phần chênh lệch rồi dùng ngay. Đổi xuống gói thấp hoặc từ tháng sang năm: áp dụng từ kỳ sau.
6. Mời một email làm thành viên. Người đó chỉ thấy bảng ca, không nhận được dữ liệu lương.
7. Hủy gói: vẫn dùng tới hết kỳ, và có thể tiếp tục lại.
8. Admin: "Thuê bao" xem khách và hóa đơn, "Hóa đơn điện tử" có bản nháp, "Workflow" có các thư tự động.

## Thay Kíp bằng phần mềm của bạn

- `themes/kip`: trang chủ và màu sắc. Bảng giá đọc từ admin, "Các gói", nên đổi giá ở đó là đủ.
- `extensions/kip-demo`: phần mềm mẫu. `src/services/board.js` cho thấy cách đọc quyền của gói: `entitlements(organizationId)` trả về gói đang chạy và giới hạn của từng tính năng (`nhan-vien`, `cua-hang`, `xuat-bang-cong`).
- Phần mềm chạy ở máy chủ khác: tạo khóa API ở trang "Gói và thành viên" rồi hỏi quyền qua API, xem `extensions/vn-saas/README.md`.

## Trước khi bán thật

- Đừng đưa nguyên bản demo này lên internet: mật khẩu ai cũng biết và cổng thanh toán là giả lập (`VN_DEMO=true`).
- Các gói mẫu để thuế là KCT (không chịu thuế). Hỏi kế toán xem phần mềm của bạn thuộc loại nào trước khi xuất hóa đơn.
- Thông tin doanh nghiệp và các chính sách là bản mẫu, cần thay bằng của bạn.
