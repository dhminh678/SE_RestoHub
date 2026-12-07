# Ảnh nguyên liệu (Issue #34)

## Cấu hình lưu trữ

Ảnh nguyên liệu dùng chung cấu hình Supabase Storage với ảnh món ăn (`apps/api/src/menu-upload.ts`):

- `SUPABASE_URL`: URL dự án Supabase (chỉ đặt ở backend).
- `SUPABASE_SERVICE_ROLE_KEY`: khóa `service_role` (tuyệt đối không đưa vào frontend hay Git).
- `SUPABASE_STORAGE_BUCKET`: tên bucket công khai dùng chung (mặc định `menu-images`).

Quy tắc lưu tệp trong cùng bucket để không ghi đè nhau:

- Ảnh món ăn (`POST /api/menu-images`): `<uuid>.webp`.
- Ảnh nguyên liệu (`POST /api/ingredient-images`): `ingredients/<uuid>.webp`.

Khi chạy local không cấu hình Supabase (`NODE_ENV !== 'production'`), tệp được lưu tại `uploads/menu/ingredients/<uuid>.webp` và phục vụ qua `/uploads/menu/...`. Ở môi trường `production`, nếu thiếu `SUPABASE_URL` hoặc `SUPABASE_SERVICE_ROLE_KEY`, API trả HTTP `503` và không ghi xuống ổ đĩa cục bộ.

## Sử dụng và API

- **Phân quyền:** Chỉ tài khoản `MANAGER` được tải ảnh lên (`POST /api/ingredient-images`) và tạo/sửa `image_url` của nguyên liệu (`POST /api/ingredients`, `PATCH /api/ingredients/:id`). Vai trò `CHEF` đọc `image_url` qua `GET /api/ingredients` trên màn hình **Kho bếp**.
- **Nén và kiểm tra:** Chấp nhận JPEG, PNG, WebP, GIF, AVIF (tối đa 10 MB đầu vào), tự động xoay theo EXIF, thu gọn và nén sang WebP không quá 2 MB.
- **Migration:** `db/migrations/004_ingredient_images.sql` bổ sung cột `image_url text NULL` cho bảng `ingredients`, giữ nguyên dữ liệu hiện có.
- **Thao tác trên giao diện (`Quản lý nguyên liệu`):** Chọn tệp ảnh để xem trước và tải lên, thay ảnh mới hoặc bấm **Gỡ ảnh** để đặt `image_url = null`. Nút lưu tự khóa khi ảnh đang tải; nếu đổi nguyên liệu trong lúc đang tải, phản hồi cũ không ghi đè nguyên liệu đang chọn; nếu upload hoặc lưu thất bại, biểu mẫu giữ nguyên dữ liệu đã nhập và ảnh hiện tại.
- **Lưu ý xóa/thay ảnh:** Thao tác gỡ hoặc thay ảnh chỉ cập nhật cột `ingredients.image_url` trong PostgreSQL, không tự ý xóa tệp trên Storage để tránh làm hỏng liên kết nếu vẫn còn bản ghi khác tham chiếu.
- **Dọn ảnh thừa (cleanup):** Chạy `npm run images:cleanup` (hỗ trợ `--dry-run` và `--older-than-hours=24`) để rà các tệp dưới `ingredients/` đã cũ quá ngưỡng an toàn (mặc định 24 giờ) và không còn được tham chiếu bởi bất kỳ bản ghi `ingredients` hay `menu_items` nào trước khi xóa khỏi Storage/ổ đĩa cục bộ.
