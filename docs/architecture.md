# Kiến trúc RestoHub

RestoHub là ứng dụng web quản lý nhà hàng cho Quản lý, Phục vụ, Bếp/Pha chế và Thu ngân. Trình duyệt gọi API để đọc và ghi dữ liệu. Express xử lý phân quyền và nghiệp vụ, PostgreSQL lưu trạng thái chính thức, còn Socket.IO thông báo thay đổi giữa các màn hình. Tài liệu này bám theo mã nguồn của bản repo đã gửi.

## 1. Kiến trúc tổng thể

```mermaid
flowchart TD
    Staff["Quản lý · Phục vụ · Bếp · Thu ngân"]
    Web["React và Vite"]
    API["Express và Socket.IO"]
    DB["PostgreSQL 16"]
    Staff --> Web
    Web -->|"REST · đọc và ghi dữ liệu"| API
    API -->|"Socket.IO · thông báo thay đổi"| Web
    API -->|"Truy vấn và transaction"| DB
```

| Thành phần | Trách nhiệm | Điểm vào |
|---|---|---|
| Web | Hiển thị màn hình theo vai trò, nhận thao tác, gọi API và làm mới dữ liệu sau sự kiện. | [`main.tsx`](../apps/web/src/main.tsx), [`api.ts`](../apps/web/src/api.ts) |
| API | Xác thực, kiểm tra quyền, xác thực dữ liệu đầu vào, thực thi nghiệp vụ và phát sự kiện. | [`server.ts`](../apps/api/src/server.ts), [`app.ts`](../apps/api/src/app.ts) |
| Truy cập dữ liệu | Pool kết nối PostgreSQL, truy vấn tham số và transaction. Các module nghiệp vụ gọi lớp `Database` trực tiếp. | [`db.ts`](../apps/api/src/db.ts) |
| Cơ sở dữ liệu | Lưu tài khoản, phiên, bàn, lịch đặt, lượt phục vụ, order, hóa đơn và kho. | [`001_initial.sql`](../db/migrations/001_initial.sql) |

Backend hiện là một ứng dụng Express chia module theo nghiệp vụ. `server.ts` đọc cấu hình và khởi động tiến trình. `createApp` nhận `Database` từ bên ngoài để cùng mã HTTP và Socket.IO có thể chạy với PostgreSQL hoặc cơ sở dữ liệu kiểm thử.

## 2. Frontend theo vai trò

| Khu vực | Trách nhiệm | File chính |
|---|---|---|
| Đăng nhập và điều hướng | Lưu phiên trong `sessionStorage`, hiển thị màn hình theo vai trò đã xác thực, quản lý kết nối Socket.IO. | `main.tsx`, `api.ts` |
| Quản lý | Nhân viên, thực đơn, sơ đồ bàn, tồn kho và báo cáo. | `admin.tsx`, `service.tsx`, `inventory.tsx` |
| Phục vụ | Sơ đồ bàn, lịch đặt, xếp khách, ghi món, theo dõi món và xác nhận đã dọn. | `service.tsx` |
| Bếp | Hàng đợi món, cập nhật tiến độ, báo hết món và xuất kho. | `kitchen.tsx`, `inventory.tsx` |
| Thu ngân | Danh sách bàn đang phục vụ, xem trước hóa đơn, xác nhận thanh toán, tra cứu và in. | `cashier.tsx` |

Các file trong bảng nằm dưới `apps/web/src/`. Dùng `api.ts` cho request, `types.ts` cho các kiểu dữ liệu dùng chung và `ui.tsx` cho thành phần dùng chung. Khi Socket.IO kết nối lại, giao diện tải trạng thái hiện tại qua API. Sau khi đăng nhập, lựa chọn hiển thị trên frontend dựa vào tài khoản, còn Express quyết định quyền cho từng thao tác.

## 3. Backend theo nghiệp vụ

Các đường dẫn trong bảng tương đối so với tiền tố `/api`. Chúng là điểm vào đại diện, với route và middleware trong mã là nơi kiểm tra hợp đồng chi tiết.

| Module | Điểm vào đại diện | Dữ liệu sở hữu |
|---|---|---|
| `auth.ts` | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout`, `GET /employees` | Vai trò, nhân viên và phiên đăng nhập |
| `catalog.ts` | `GET /menu-categories`, `GET /menu-items`, `PATCH /menu-items/:id` | Nhóm món, món, giá hiện tại và trạng thái phục vụ |
| `tables.ts` | `GET /tables`, `POST /reservations`, `POST /tables/:id/visits`, `POST /visits/:id/release`, `POST /tables/:id/cleaned` | Bàn, lịch đặt và lượt phục vụ |
| [`modules/orders/`](../apps/api/src/modules/orders) | `POST /visits/:id/orders`, `POST /orders/:id/send`, `GET /kitchen/queue`, `PATCH /order-items/:id` | Phiếu gọi món, món trong lượt và trạng thái chế biến |
| `checkout.ts` | `POST /visits/:id/invoice-preview`, `POST /visits/:id/checkout`, `GET /invoices`, `POST /vouchers` | Hóa đơn, chi tiết hóa đơn và voucher |
| `inventory.ts` | `GET /ingredients`, `GET/POST /stock-receipts`, `GET/POST /stock-issues` | Nguyên liệu, tồn và phiếu nhập/xuất |
| `reports.ts` | `GET /reports/revenue` | Số liệu tổng hợp từ hóa đơn, lượt phục vụ và bàn |

Module gọi món chia thành ba file trong `apps/api/src/modules/orders/`.

| File | Trách nhiệm |
|---|---|
| [`order-routes.ts`](../apps/api/src/modules/orders/order-routes.ts) | Kiểm tra quyền và request, trả HTTP và phát sự kiện sau khi thao tác ghi thành công. |
| [`order-service.ts`](../apps/api/src/modules/orders/order-service.ts) | Điều phối transaction, chống ghi trùng, kiểm tra lượt đang mở và chuyển trạng thái món. |
| [`order-repository.ts`](../apps/api/src/modules/orders/order-repository.ts) | Truy vấn và ghi order, dòng món và hàng đợi bếp. |

Hàm khóa lượt phục vụ nằm trong `tables.ts`, được dùng chung bởi module gọi món và thanh toán. Các module khác vẫn nằm trực tiếp trong `apps/api/src/`.

`auth.ts` kiểm tra JWT, phiên còn hiệu lực và tài khoản đang hoạt động. Router nghiệp vụ dùng middleware kiểm tra vai trò và Zod kiểm tra dữ liệu đầu vào. `http.ts` cung cấp cách xử lý lỗi chung. Các module giữ quy tắc tính tiền, thay đổi trạng thái và quyền truy cập ở phía API.

## 4. Luồng gọi món và đồng bộ bếp

```mermaid
sequenceDiagram
    participant W as Phục vụ
    participant A as Express và Socket.IO
    participant D as PostgreSQL
    participant K as Màn hình bếp

    W->>A: POST /visits/:id/orders với send=true
    A->>D: Lưu phiếu, giá chốt và trạng thái QUEUED
    D-->>A: Commit
    A-->>K: NEW_ORDER_EVENT
    A-->>W: Trả phiếu đã ghi
    K->>A: GET /kitchen/queue
    A-->>K: Hàng đợi hiện tại
    K->>A: PATCH /order-items/:id với action và version
    A->>D: Kiểm tra và ghi trạng thái
    D-->>A: Commit
    A-->>W: Sự kiện trạng thái hoặc hoàn thành món
```

Sự kiện được phát sau khi transaction thành công. Giao diện lấy trạng thái hiện hành từ API khi tải trang hoặc kết nối lại.

| Sự kiện | Dữ liệu để giao diện xử lý |
|---|---|
| `NEW_ORDER_EVENT` | Phiếu đã gửi bếp kèm các dòng món. |
| `ORDER_ITEM_UPDATED_EVENT`, `DISH_COMPLETED_EVENT` | Mã dòng món, mã lượt, số bàn, tên món, trạng thái và phiên bản. |
| `TABLE_UPDATED_EVENT` | ID bàn cần tải lại. |
| `MENU_UPDATED_EVENT` | ID món cần tải lại. |

Socket.IO xác thực token khi kết nối và kiểm tra lại phiên định kỳ. `app.ts` đưa socket vào room theo vai trò và phiên. Quyền nhận từng sự kiện được giới hạn theo nơi phát sự kiện khi có danh sách vai trò đi kèm.

## 5. Quy tắc dữ liệu cần bảo toàn

| Khu vực | Quy tắc hiện tại |
|---|---|
| Lịch đặt | PostgreSQL chặn hai khoảng giờ trùng nhau trên cùng một bàn với lịch đang hoạt động hoặc đã xếp chỗ. Mỗi bàn chỉ có một lượt phục vụ chưa đóng. |
| Bàn | `AVAILABLE → OCCUPIED → CLEANING → AVAILABLE`. Phục vụ xác nhận dọn xong thì bàn mới trở lại trạng thái sẵn sàng. |
| Món | Luồng chế biến là `DRAFT → QUEUED → COOKING → DONE → SERVED`; món có thể được hủy theo điều kiện nghiệp vụ. API dùng `version` để phát hiện thao tác trên dữ liệu cũ và lưu giá chốt theo dòng món. |
| Thanh toán | API xem trước số tiền và trả `quote_key`. Khi xác nhận, API tính lại, đối chiếu khóa, ghi hóa đơn và chi tiết, đóng lượt và chuyển bàn sang chờ dọn trong cùng transaction. Mỗi lượt có tối đa một hóa đơn. In và in lại dùng hóa đơn đã lưu. |
| Nhập và xuất kho | Ghi phiếu, chi tiết và cập nhật lượng tồn trong cùng transaction. Một dòng xuất vượt tồn làm toàn bộ lần ghi thất bại. |
| Gửi lại yêu cầu | Giữ `request_id` cho lần thử lại của cùng một thao tác ở các API tạo order, thanh toán, nhập và xuất kho. |
| Báo cáo | Doanh thu lấy từ hóa đơn `PAID` theo thời điểm thanh toán. Khoảng ngày kết thúc loại trừ và được tính theo `Asia/Ho_Chi_Minh`. Tiền và ID dạng chuỗi ở các điểm giao tiếp đã dùng kiểu này. |

Chi tiết thực thể và từ điển dữ liệu nằm trong [tài liệu thiết kế](design.md). Khi bổ sung thay đổi schema, tạo migration kế tiếp và kiểm tra dữ liệu từ phiên bản trước.

## 6. Cấu hình chạy và triển khai

| Môi trường | Frontend | API và dữ liệu |
|---|---|---|
| Local | Vite cổng `5173`, proxy `/api` và `/socket.io` sang cổng `3000`. | Express và Socket.IO cùng tiến trình, PostgreSQL chạy theo `compose.yaml` hoặc dùng máy chủ sẵn có. |
| Kiểm thử | `npm run check` kiểm tra kiểu và `npm run build` tạo bản build web và API. | `npm test` mặc định dùng PGlite. GitHub Actions chạy migration và cùng bộ test trên PostgreSQL 16 trong cơ sở dữ liệu kiểm thử. |
| Demo theo thiết kế | Vercel build frontend, `VITE_API_URL` trỏ đến API. | Render chạy Express/Socket.IO, `WEB_ORIGINS` cho phép origin của frontend, `DATABASE_URL` trỏ đến Supabase. |

[Xem cách thiết lập và chạy dự án](../README.md)

## 7. Hướng mở rộng theo backlog

[Xem kiến trúc đích trong design.md](design.md#3-thiết-kế-kiến-trúc). Outbox Worker, scheduler và schema đích là các bước triển khai tiếp theo. Khi xử lý phần thanh toán, cần xác định cách chuyển từ hóa đơn theo lượt phục vụ sang hóa đơn theo Order với các lượt cũ có nhiều phiếu.

| Hạng mục | Nơi bổ sung và điểm cần thống nhất |
|---|---|
| RH-05 · Tải ảnh | Mở rộng quản lý món. Chốt nơi lưu bền vững, quyền tải, giới hạn ảnh, URL trả về và cách giữ ảnh cũ khi tải thất bại. |
| RH-06 · Quản lý voucher | Mở rộng module thanh toán và màn hình Quản lý. Dùng cùng quy tắc áp dụng voucher ở bước xem trước và chốt hóa đơn. |
| RH-07 · KDS | Mở rộng màn hình bếp dựa trên mốc thời gian và định danh của phiếu/dòng món. Kiểm tra âm báo và đồng bộ lại khi mất kết nối. |
| RH-08, RH-09 · Báo cáo | Mở rộng `reports.ts`. Thống nhất khoảng ngày, múi giờ và công thức để bảng, biểu đồ và tệp xuất dùng cùng số liệu. |
| RH-12 · Nhiều instance | Hạng mục mở rộng. Cần chốt cơ chế chia sẻ sự kiện, giới hạn đăng nhập và hành vi thu hồi phiên giữa các instance trước khi đổi mô hình triển khai. |

Các hạng mục trên thuộc backlog. Phạm vi đã triển khai được ghi trong [`docs/implementation.md`](implementation.md). Khi thay đổi API, schema hoặc sự kiện, ghi trong PR các module bị ảnh hưởng, cách tương thích với dữ liệu cũ và kịch bản đã kiểm tra. Quy ước làm việc trong repo nằm ở [`AGENTS.md`](../AGENTS.md).
