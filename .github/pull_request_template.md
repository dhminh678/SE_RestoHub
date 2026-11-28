## Issue liên quan

<!-- Điền Closes #12 nếu PR hoàn thành issue. Dùng Refs #12 nếu issue còn việc. Thay 12 bằng số issue thực tế. -->

## Thay đổi

<!-- Tóm tắt kết quả của PR. Nêu ảnh hưởng đến giao diện, API hoặc dữ liệu nếu có. -->

## Kiểm thử

- [ ] `npm run check`
- [ ] `npm run build`
- [ ] `npm test`

<!-- Chỉ đánh dấu các lệnh đã chạy thành công. Ghi lý do nếu bỏ qua. Với thay đổi UI hoặc luồng nghiệp vụ, ghi bước kiểm tra thủ công, vai trò và kết quả. -->

## Migration và cấu hình

<!-- Nếu có, ghi tên migration, biến trong .env.example và thứ tự triển khai. Nêu cách kiểm tra migration hoặc ảnh hưởng đến dữ liệu cũ. -->

## Lưu ý cho reviewer

<!-- Ghi tệp cần xem kỹ, phụ thuộc, ảnh chụp màn hình hoặc quyết định cần góp ý, nếu có. -->

## Checklist

- [ ] Không chứa `.env`, khóa bí mật, token hoặc dữ liệu khách hàng thật; đã cập nhật `.env.example` nếu thêm biến môi trường mới.
- [ ] Nếu thay đổi schema Zod, API hoặc sự kiện Socket.IO: đã cập nhật `apps/web/src/types.ts`, bên gọi, ca kiểm thử trong `tests/*.test.ts` và tài liệu liên quan.
- [ ] Nếu thay đổi nghiệp vụ ghi dữ liệu hoặc schema: đã bọc trong transaction, giữ nguyên cơ chế `request_id` (nếu có), chỉ phát Socket.IO sau khi commit và thêm migration kế tiếp thay vì sửa migration cũ.
- [ ] Nếu thay đổi giao diện: đã xử lý trạng thái tải/rỗng/lỗi, chống gửi lặp, dọn listener Socket.IO đúng vòng đời và kiểm tra theo màn hình vai trò (Phục vụ `390×844`, Bếp `1024×768`, Quản lý/Thu ngân `1440×900`).
