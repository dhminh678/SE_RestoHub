# Sửa nhóm và xóa mềm thực đơn

## Sử dụng

Đăng nhập Quản lý, mở **Thực đơn → Quản lý nhóm món**. Chọn **Sửa nhóm**, nhập tên và bấm **Lưu nhóm**. Tên mới xuất hiện trên các món thuộc nhóm sau khi cập nhật dữ liệu.

Bấm **Xóa nhóm** và xác nhận để xóa nhóm trống. Nếu nhóm còn món chưa bị xóa, hệ thống yêu cầu chuyển món sang nhóm khác hoặc xóa các món trước. Món ngừng phục vụ vẫn được tính là món còn trong nhóm.

Bấm **Thêm món mới** hoặc **Sửa** trên thẻ món để mở hộp thoại nhập thông tin ngay trên màn hình. Hộp thoại giữ thông tin đã nhập khi lưu lỗi, khóa đóng trong lúc lưu/tải ảnh và hỗ trợ Escape để đóng khi đang rảnh. Sau khi đóng, con trỏ trở lại nút Sửa. Khi thêm hoặc sửa món, dùng **Chọn ảnh món** để tải ảnh, URL ảnh được ứng dụng tự lưu. Khi có ảnh, bấm **Xóa ảnh hiện tại** để gỡ phần xem trước, sau đó **Lưu món** để lưu món không có ảnh. Đóng hộp thoại trước khi lưu sẽ bỏ thay đổi gỡ ảnh.

Bấm **Xóa món** trên thẻ món và xác nhận. Món được ẩn khỏi thực đơn. Đơn đã gửi bếp tiếp tục xử lý và thanh toán theo dữ liệu đã lưu. Hóa đơn, chi tiết món và doanh thu lịch sử giữ nguyên.

Phiếu đang soạn giữ nguyên các dòng món. Khi nhận cập nhật thực đơn có món bị xóa/ngừng phục vụ, Phục vụ thấy tên món cần bỏ và nút **Gửi bếp** bị khóa. Bấm **Bỏ** ở món đó rồi gửi các món còn lại. Nếu API nhận request gọi món cũ trước khi giao diện cập nhật, API trả lỗi và giao diện giữ phiếu để sửa.

## API và phân quyền

Các endpoint ghi yêu cầu tài khoản `MANAGER`. ID tiếp tục là chuỗi tại biên API.

| Endpoint | Dữ liệu gửi | Kết quả |
|---|---|---|
| `PATCH /api/menu-categories/:id` | `{ "name": "Mì cay" }` | 200, nhóm đã sửa |
| `DELETE /api/menu-categories/:id` | Không cần body | 204, xóa mềm nhóm trống |
| `DELETE /api/menu-items/:id` | Không cần body | 204, xóa mềm món |

- Tên rỗng/quá 80 ký tự trả 400. Tên nhóm trùng trả 409 theo quy tắc UNIQUE hiện có.
- Xóa nhóm còn món hoặc tạo/chuyển món vào nhóm đã xóa trả 409.
- Sửa món/nhóm đã xóa trả 404. DELETE lặp lại cùng ID đã xóa trả 204 và giữ thời điểm xóa ban đầu. ID chưa tồn tại trả 404.
- Gọi thêm hoặc gửi phiếu nháp chứa món đã xóa/ngừng phục vụ trả 409. Có thể hủy dòng nháp đó rồi gửi các dòng hợp lệ còn lại.
- `GET /api/menu-categories` và `GET /api/menu-items` chỉ trả dữ liệu chưa xóa.
- `/api/kitchen/queue` và danh sách món trong lượt bổ sung `category_id`, `category` để KDS tiếp tục lọc món đã gửi dù món/nhóm đã xóa khỏi thực đơn.
- Sau khi commit, `MENU_UPDATED_EVENT` được phát với `{ id }` cho món hoặc `{ category_id }` cho nhóm. Các màn hình tải lại dữ liệu qua API.

## Dữ liệu và đồng thời

Migration `002_menu_soft_delete.sql` bổ sung `deleted_at TIMESTAMPTZ NULL` cho `menu_categories` và `menu_items`. Các bản ghi cũ có giá trị NULL. Xóa món đồng thời đặt `is_available=false`. Khóa ngoại, tên/đơn giá đã chốt của món trong đơn và hóa đơn được giữ lại.

Các thao tác ghi danh mục dùng transaction và cùng advisory lock PostgreSQL `72190642`, kiểm tra lại quan hệ trước khi ghi. Điều này tuần tự hóa thao tác xóa nhóm với thêm/chuyển món trên nhiều tiến trình API. Gọi món/gửi phiếu giữ khóa chia sẻ trên món, xóa món giữ khóa cập nhật. Khi gửi và xóa xảy ra đồng thời, hoặc phiếu được gửi hợp lệ trước khi xóa và Bếp tiếp tục xử lý, hoặc API từ chối món đã xóa.

Ràng buộc UNIQUE hiện có tiếp tục giữ mã món và tên nhóm đã xóa. Dùng mã/tên mới khi tạo bản ghi mới. Tệp ảnh hiện có được giữ trên Storage.

## Triển khai

Chạy từ thư mục gốc, dùng file env kết nối đúng cơ sở dữ liệu của backend.

```powershell
npm ci --include=dev
node --env-file=.env scripts/migrate.mjs
npm run check
npm run build
npm test
```

Triển khai migration trước backend mới, sau đó frontend. Trên Supabase có thể chạy migration từ máy cục bộ với `DATABASE_URL` trỏ đến Supabase. Không commit file env. Chạy lại migration bằng cùng lệnh, runner chỉ thực hiện tệp chưa ghi trong `schema_migrations`.

`npm run demo` và bộ test áp dụng đầy đủ các migration theo thứ tự. `scripts/seed.mjs` bỏ qua nhóm đã xóa khi tìm nhóm để tạo dữ liệu mẫu.

## Kiểm thử

`tests/catalog-delete.test.ts` kiểm tra quyền, tên rỗng/trùng, xóa nhóm còn món, xóa lặp, xóa mềm, chặn gọi món/gửi nháp, xử lý tiếp ở KDS và tính bất biến hóa đơn/báo cáo. Có kịch bản thêm/chuyển món đồng thời với xóa nhóm, gửi phiếu đồng thời với xóa món, nâng cấp dữ liệu từ migration 001, xác nhận/hủy thao tác trên UI và giữ các dòng phiếu còn lại.

Bộ test mặc định dùng PGlite. Để chạy cùng các kịch bản với PostgreSQL, cấu hình `TEST_DATABASE_URL` theo hướng dẫn trong `README.md`.


## Kết quả bản bàn giao

- Kiểm tra kiểu TypeScript và build đạt. Các kiểm thử liên quan đến hộp thoại thực đơn và ảnh món đạt 9/9 với PGlite.
- Kiểm tra Chromium headless qua API thật với Quản lý `1440×900`, Phục vụ `390×844`, Bếp `1024×768` đã đạt. Luồng gồm đổi tên nhóm, hủy/xác nhận xóa nhóm trống, chặn xóa nhóm còn món, xóa món khi Phục vụ đang soạn phiếu, đồng bộ Socket.IO, bỏ dòng bị xóa và gửi các dòng còn lại. Bếp tiếp tục chế biến món đã gửi dù món bị xóa khỏi thực đơn.
- PostgreSQL 16 có thể kiểm tra qua `TEST_DATABASE_URL` hoặc CI. Kết quả cục bộ trên không phải kết quả CI của patch mới.

Ảnh kiểm chứng:

- [Quản lý](evidence/menu-management/manager-1440.png).
- [Phiếu của Phục vụ](evidence/menu-management/waiter-cart-390.png).
- [Bếp tiếp tục chế biến](evidence/menu-management/kitchen-1024.png).
