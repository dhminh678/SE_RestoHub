# Hướng dẫn làm việc với RestoHub

Tệp này áp dụng cho toàn bộ repo. RestoHub là đồ án quản lý nhà hàng, phục vụ bốn vai trò: Quản lý, Phục vụ, Bếp và Thu ngân. Giao diện dùng React, Vite và TypeScript. API dùng Express, PostgreSQL 16 và Socket.IO. Dùng Node.js 24 theo `.nvmrc` và `package.json`.

## Nguồn tham chiếu

- Đọc GitHub Issue đang làm để xác định phạm vi và tiêu chí nghiệm thu.
- Đọc `README.md` để chạy dự án, `docs/design.md` để hiểu thiết kế và `docs/implementation.md` để biết phạm vi đã triển khai.
- Khi có sẵn `git-workflow.md` và `RestoHub_Issue_Backlog.md`, dùng chúng để tra quy ước Git và chia đầu việc. Xác minh route, payload, trạng thái và phân quyền trong mã trước khi nối giao diện. Các endpoint ghi **đề xuất** trong backlog cần được triển khai trước khi dùng với API thật.
- Với thay đổi giao diện, đối chiếu màn hình liên quan với prototype hoặc bản mẫu trong tài liệu phân tích. Nếu yêu cầu trong tài liệu khác hành vi hiện tại, nêu rõ điểm khác biệt trong PR.

## Vị trí mã nguồn

| Đường dẫn | Nội dung |
|---|---|
| `apps/web/src/` | Màn hình theo vai trò, API client, giao diện dùng chung và CSS. |
| `apps/api/src/` | Route Express, xác thực, phân quyền, nghiệp vụ, truy cập PostgreSQL và Socket.IO. |
| `db/migrations/` | Lược đồ, ràng buộc và chỉ mục PostgreSQL. |
| `scripts/` | Migration, dữ liệu demo và tạo tài khoản Quản lý ban đầu. |
| `tests/` | Kiểm thử tích hợp HTTP, Socket.IO và cơ sở dữ liệu. |
| `.github/workflows/ci.yml` | CI kiểm tra kiểu, build, migration và kiểm thử với PostgreSQL 16. |

## Chạy và kiểm tra

Chạy lệnh từ thư mục gốc repo.

```bash
npm ci --include=dev
npm run check
npm run build
npm test
```

- Khi cần chạy web local, cấu hình `.env` theo `.env.example`, khởi động PostgreSQL, chạy `npm run db:migrate` và `npm run db:seed`, sau đó chạy `npm run dev`. Mở `http://localhost:5173`. API mặc định nghe cổng 3000.
- `npm test` mặc định dùng PGlite. Khi kiểm tra qua PostgreSQL 16, dùng cơ sở dữ liệu kiểm thử riêng, chạy migration với `DATABASE_URL` trỏ đến đó, rồi chạy test với `TEST_DATABASE_URL` trỏ cùng nơi. Bộ kiểm thử ghi dữ liệu vào cơ sở dữ liệu được chỉ định.
- Báo cáo chính xác các lệnh và kịch bản đã chạy. Với lỗi hồi quy mà bộ test hiện tại chưa bao phủ, bổ sung ca kiểm thử phù hợp.

## Frontend

- Dùng lại API client trong `apps/web/src/api.ts`, các kiểu dữ liệu dùng chung trong `apps/web/src/types.ts`, các thành phần chung trong `ui.tsx` và bố cục hiện có. Giao diện lấy vai trò từ tài khoản đã xác thực. Quyền thao tác do API kiểm tra.
- Với màn hình có truy vấn hoặc biểu mẫu, xử lý trạng thái đang tải, dữ liệu rỗng và lỗi. Giữ nội dung người dùng đã nhập khi yêu cầu thất bại và tránh gửi lặp khi thao tác đang xử lý.
- Khi sửa UI, kiểm tra thiết bị phù hợp với vai trò: Phục vụ ở 390×844, Bếp ở 1024×768, Quản lý và Thu ngân ở 1440×900. Với thay đổi luồng, thử thao tác bằng tài khoản đúng vai trò trên trình duyệt.
- Với Socket.IO, dọn listener đúng vòng đời. Sau khi kết nối lại, tải dữ liệu hiện hành qua API và kiểm tra việc nhận lại sự kiện không tạo bản ghi hoặc thẻ trùng.

## Backend và dữ liệu

- Đặt route mới trong module nghiệp vụ tương ứng dưới `/api`. Dùng lại Zod, middleware xác thực/kiểm tra vai trò và xử lý lỗi trong `auth.ts`, `http.ts`. Truy vấn PostgreSQL dùng tham số.
- Giữ nguyên hợp đồng hiện có trừ khi issue yêu cầu thay đổi. Nếu đổi schema Zod, request, response hoặc payload Socket.IO ở API, cập nhật kiểu dữ liệu frontend trong `apps/web/src/types.ts`, bên gọi, kiểm thử và tài liệu liên quan trong cùng PR.
- Giữ các thao tác phụ thuộc nhau trong cùng transaction, đặc biệt khi thanh toán, chuyển trạng thái bàn và cập nhật tồn kho. Bảo toàn xử lý gửi lại qua `request_id` ở các luồng đang dùng cơ chế này. Chỉ phát sự kiện cập nhật sau khi dữ liệu đã được ghi thành công.
- Duy trì ID và tiền dạng chuỗi tại biên API theo hợp đồng hiện tại. Dùng thời điểm thanh toán để tính doanh thu từ hóa đơn `PAID`; kỳ báo cáo kết thúc loại trừ theo múi giờ `Asia/Ho_Chi_Minh`.
- Khi đổi schema, thêm migration kế tiếp có số thứ tự và kiểm tra cả cơ sở dữ liệu mới lẫn cơ sở dữ liệu đã chạy bản trước. Giữ nguyên các migration đã áp dụng ở môi trường chung.
- Để thông tin cấu hình thật trong `.env` hoặc biến môi trường. Khi thêm biến, cập nhật `.env.example` và hướng dẫn cần thiết. Giữ secret, token và dữ liệu khách hàng ngoài commit và log.

## Commit và pull request

- Nếu có số GitHub Issue, đặt nhánh theo `<type>/<issue>-<slug>`, ví dụ `feat/12-order-status`. Mở PR vào `main` và giữ thay đổi trong phạm vi issue.
- Viết tiêu đề và phần mô tả commit bằng **tiếng Anh**, kể cả squash commit. Dùng dạng `type(scope): summary`, ví dụ `fix(checkout): prevent duplicate payments`.
- Dùng `Closes #12` khi PR hoàn thành issue hoặc `Refs #12` khi chỉ xử lý một phần. Ghi kết quả kiểm thử, thay đổi API, migration hoặc biến môi trường nếu có. Chỉ đánh dấu các kiểm tra thực tế đã đạt.
