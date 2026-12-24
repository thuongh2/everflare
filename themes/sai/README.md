# SẢI: mẫu cửa hàng giày thể thao

## Bật dữ liệu mẫu

```
docker compose up -d --build
docker compose exec app node sample-shoe-store.mjs
docker compose restart app
```

Lệnh thứ hai thêm 10 mẫu giày (120 SKU theo màu và size), 4 danh mục, 4 trang nội dung, trang chủ, COD và phí giao 30.000 đ. Cài đặt bạn đã có được giữ nguyên. Cửa hàng đã có sản phẩm riêng thì lệnh dừng lại; thêm `--force` nếu vẫn muốn nạp.

## Sửa ở đâu

| Muốn đổi | Vào |
|---|---|
| Banner, các khối trang chủ, menu, chân trang | Quản trị, mục Widgets (các khối tên bắt đầu bằng "SẢI:") |
| Tên cửa hàng và logo | Quản trị, Settings |
| Sản phẩm, ảnh, giá, tồn kho | Quản trị, Catalog, Products |
| Trang Đổi trả, Giao hàng, Về cửa hàng | Quản trị, CMS Pages. Điền các chỗ có dấu `[Điền: …]` |
| Màu chủ đạo, bo góc | `src/pages/all/sai.css`, các biến ở đầu file, rồi `docker compose up -d --build` |
| Màu mới trong ô chọn màu | `COLOURS` trong `src/components/frontStore/catalog/VariantSelector.jsx` |

Thuộc tính màu và size dùng mã `mau_sac` và `co_giay`. Giữ hai mã này để ô chọn màu và size hoạt động.

Tên giày, mô tả, giá và hình vẽ đều là mẫu. Thay hết trước khi bán. Font Archivo dùng giấy phép OFL (`public/fonts/OFL.txt`).
