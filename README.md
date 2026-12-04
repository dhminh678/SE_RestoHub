# RestoHub

Ứng dụng web quản lý nhà hàng của Nhóm 7, môn Nhập môn Công nghệ Phần mềm. Kho mã triển khai luồng vận hành cơ bản cho Quản lý, Phục vụ, Bếp/Pha chế và Thu ngân.

Tham khảo thêm:
- [Tài liệu thiết kế](docs/design.md) và [đối chiếu phạm vi triển khai](docs/implementation.md)
- [Kiến trúc hệ thống](docs/architecture.md)
- [Backlog hoàn thiện](docs/RestoHub_Issue_Backlog.md) và [quy trình Git của nhóm](docs/git-workflow.md)
- [Hướng dẫn làm việc trong repo](AGENTS.md)

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `apps/web` | React, Vite, TypeScript. Giao diện tách theo vai trò (`admin.tsx`, `service.tsx`, `kitchen.tsx`, `cashier.tsx`, `inventory.tsx`), kiểu dữ liệu dùng chung (`types.ts`) và Socket.IO client. |
| `apps/api` | Express, TypeScript, JWT/RBAC, Socket.IO và truy cập PostgreSQL. |
| `db/migrations` | 18 bảng nghiệp vụ, ràng buộc và chỉ mục PostgreSQL. |
| `scripts` | Chạy migration (`migrate.mjs`), nạp dữ liệu mẫu (`seed.mjs`), tạo Quản lý ban đầu (`bootstrap.mjs`) và chạy demo nhanh không cần Docker (`demo.mjs`). |
| `tests` | Kiểm thử tích hợp HTTP, Socket.IO và cơ sở dữ liệu: luồng tổng thể (`workflow.test.ts`) và các bộ test tách theo nghiệp vụ (`auth`, `catalog`, `tables`, `orders`, `checkout`, `inventory`, `reports`) cùng helper `support.ts`. |
| `.github` | Mẫu Issue/PR và workflow CI kiểm tra kiểu, build, migration và kiểm thử PostgreSQL 16 trên GitHub Actions. |
| `docs` | Tài liệu phân tích, thiết kế, kiến trúc, backlog, triển khai và quy trình Git. |
| `compose.yaml`, `render.yaml`, `vercel.json` | Cấu hình PostgreSQL cục bộ, API và frontend. |

## Chạy cục bộ

Yêu cầu Node.js 24 (xem `.nvmrc`) và npm. Trước hết cài đặt các gói từ thư mục gốc:

```bash
npm ci --include=dev
```

### Cách 1: Chạy thử nhanh không cần Docker / PostgreSQL

Dùng khi muốn xem nhanh giao diện và luồng liên vai trò bằng cơ sở dữ liệu nhúng PGlite trong bộ nhớ (dữ liệu sẽ đặt lại khi tắt server):

```bash
npm run demo
```

Mở [giao diện cục bộ](http://localhost:5173). Các tài khoản dùng thử gồm `manager`, `waiter`, `chef`, `cashier` với mật khẩu chung `password123456` (kèm dữ liệu mẫu bàn `B01`–`B04`, thực đơn, nguyên liệu và voucher `SALE10`).

### Cách 2: Chạy đầy đủ với PostgreSQL 16

Cần Docker Compose hoặc PostgreSQL 16 sẵn có (đặt lại `DATABASE_URL` trong `.env` nếu dùng máy chủ riêng).

```bash
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Điền chuỗi vừa tạo vào `JWT_SECRET` trong `.env`. Đặt `SEED_PASSWORD` ít nhất 12 ký tự, tối đa 72 byte để nạp dữ liệu demo. Trên Windows dùng Git Bash cho lệnh `cp` hoặc dùng `Copy-Item .env.example .env` trong PowerShell.

```bash
docker compose up -d --wait db
npm run db:migrate
npm run db:seed
npm run dev
```

Mở [giao diện cục bộ](http://localhost:5173). Các tài khoản demo là `manager`, `waiter`, `chef`, `cashier`, dùng mật khẩu bạn đặt trong `SEED_PASSWORD`. Có thể dùng bốn tab riêng để thử luồng liên vai trò. Vite chuyển tiếp `/api` và `/socket.io` đến cổng 3000. Kiểm tra kết nối qua [API health](http://localhost:3000/api/health).

### Khi VS Code không tìm thấy thư viện

Mở thư mục gốc RestoHub có cả `package.json` và `package-lock.json`. Từ thư mục này, kiểm tra `node -v` (Node.js 24) và chạy `npm ci --include=dev`, sau đó chạy `npm run check`. Lệnh kiểm tra bao gồm mã API, giao diện và TypeScript của bộ kiểm thử.

Nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd ci --include=dev` và `npm.cmd run check`. Khi lệnh kiểm tra đã qua mà VS Code còn báo lỗi cũ, mở một tệp TypeScript, chọn **TypeScript: Select TypeScript Version → Use Workspace Version** rồi chạy **TypeScript: Restart TS Server** trong Command Palette.

### Luồng demo

1. Phục vụ chọn B01, xếp hai khách, thêm món Cơm gà và gửi bếp.
2. Bếp mở KDS, chọn **Bắt đầu chế biến** rồi **Hoàn thành**.
3. Phục vụ chọn **Đã phục vụ**.
4. Thu ngân chọn B01, xem trước hóa đơn (có thể áp mã `SALE10` khi chạy `npm run demo`), xác nhận đã nhận tiền và in.
5. Phục vụ xác nhận **Đã dọn xong**. Bàn quay lại **Trống**.
6. Quản lý xem doanh thu và lập phiếu nhập kho. Bếp lập phiếu xuất trong giới hạn số tồn.

## Kiểm tra

```bash
npm run check
npm run build
npm test
```

`npm test` chạy toàn bộ `tests/*.test.ts` bằng `node --import tsx --test`, gồm kiểm thử tổng thể (`workflow.test.ts`) và các bộ kiểm thử tách theo nghiệp vụ (`auth`, `catalog`, `tables`, `orders`, `checkout`, `inventory`, `reports`).

Mặc định kiểm thử dùng PostgreSQL nhúng PGlite để chạy migration và luồng tích hợp. GitHub Actions chạy cùng bộ kiểm thử trên dịch vụ PostgreSQL 16 được tạo mới. Để chạy với PostgreSQL riêng, tạo **cơ sở dữ liệu kiểm thử trống**, chạy migration với `DATABASE_URL` trỏ vào đó rồi đặt `TEST_DATABASE_URL` cùng giá trị khi chạy `npm test` (`tests/support.ts` tự tạo và dọn schema riêng cho từng tệp test để tránh xung đột).

## Triển khai

| Thành phần | Thiết lập |
|---|---|
| PostgreSQL | Tạo cơ sở dữ liệu Supabase hoặc PostgreSQL tương thích có extension `btree_gist`. Chạy `npm run db:migrate` với `DATABASE_URL` dành cho cơ sở dữ liệu triển khai. |
| Lưu trữ ảnh thực đơn | Tạo bucket (ví dụ `menu-images`) trong **Supabase → Storage → New bucket** và bật **Public bucket** (hoặc cấu hình policy đọc công khai `SELECT` trên bucket) để trình duyệt tải được ảnh qua URL. Lấy `Project URL` (`SUPABASE_URL`) và khóa `service_role` (`SUPABASE_SERVICE_ROLE_KEY`) tại **Project Settings → API**, rồi khai báo cùng `SUPABASE_STORAGE_BUCKET` ở biến môi trường backend trên Render (tuyệt đối không đưa `service_role` vào frontend hoặc Git). |
| Tài khoản ban đầu | Chạy `npm run db:bootstrap` cùng `DATABASE_URL`, `BOOTSTRAP_PASSWORD` và, nếu cần, `BOOTSTRAP_USERNAME` / `BOOTSTRAP_FULL_NAME`. |
| API | Dùng cấu hình Render ở thư mục gốc (`render.yaml`). Khai báo `DATABASE_URL`, `JWT_SECRET`, `WEB_ORIGINS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` và `SUPABASE_STORAGE_BUCKET`. Danh sách `WEB_ORIGINS` gồm các origin giao diện, phân cách bằng dấu phẩy. `TRUST_PROXY_HOPS` theo số lớp proxy tin cậy thực tế. |
| Frontend | Dùng cấu hình Vercel ở thư mục gốc (`vercel.json`). Đặt `VITE_API_URL` bằng origin HTTPS của API, ví dụ `https://api.example.com`, rồi build lại. |

Cấu hình mẫu dành cho một tiến trình API. Các bước triển khai thực tế và chỉ tiêu tải/độ sẵn sàng cần được kiểm tra trên môi trường mục tiêu. Dữ liệu demo dành cho môi trường cục bộ. Tệp `.env` được bỏ qua bởi Git.
