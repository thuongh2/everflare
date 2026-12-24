# NẾP: cửa hàng quần áo demo

Thương hiệu, tranh và sản phẩm đều tự làm cho bản demo này. Chữ dùng Bricolage Grotesque, Be Vietnam Pro và Archivo (giấy phép OFL, xem `public/fonts`).

## Chạy

```sh
docker compose -f docker-compose.nep.yml up -d --build
```

| Địa chỉ | Dùng để |
|---|---|
| http://localhost:3001 | Cửa hàng |
| http://localhost:3001/admin | Quản trị: `demo@nep.example` / `nepdemo123` |
| http://localhost:8025 | Hộp thư Mailpit: mọi email cửa hàng gửi ra |

Bản demo có database riêng, không đụng tới cửa hàng trong `docker-compose.yml`. Đổi cổng bằng `NEP_PORT` và `NEP_MAIL_PORT`.

## Đi hết quy trình

1. Mở một sản phẩm, xem bảng thông số, nhập chiều cao và cân nặng để được gợi ý size, thêm vào giỏ.
2. Đặt hàng. Chọn COD, "Thanh toán thử" (tự chọn thành công hay thất bại) hoặc chuyển khoản.
3. Quản trị → **Kho và giao hàng → Xác nhận**: xác nhận đơn COD. Đơn đã trả tiền tự xác nhận nhờ workflow. Đơn chuyển khoản: mở đơn và xác nhận đã nhận tiền.
4. **Lấy hàng** (gộp theo kệ) → **Đóng gói** (gõ SKU, in phiếu giao) → **Bàn giao** cho "Giao hàng thử".
5. Kiện tự chạy, khoảng 2 phút là tới "Đang giao tới khách". Khách xem ở trang "Theo dõi đơn hàng".
6. **Đang giao**: bấm giao thành công, hoặc giao không thành công rồi hoàn về kho.
7. **Đối soát COD**: nhập số phiên để ghi nhận tiền về. **Tồn kho**: nhập hàng, kiểm kho, xem nhật ký.
8. Xem kết quả ở chuông thông báo, Workflow, Hóa đơn điện tử (nháp) và hộp thư.

## Không đưa bản demo này lên mạng

Nó có mật khẩu ai cũng biết và cổng thanh toán giả. Cổng "Thanh toán thử" và "Giao hàng thử" chỉ tồn tại khi có `VN_DEMO=true`. Chính sách và thông tin pháp lý là nội dung mẫu.
