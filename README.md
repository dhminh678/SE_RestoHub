# RestoHub

Ứng dụng web quản lý nhà hàng của Nhóm 7, môn Nhập môn Công nghệ Phần mềm. Kho mã triển khai luồng vận hành cơ bản cho Quản lý, Phục vụ, Bếp/Pha chế và Thu ngân. Xem [tài liệu thiết kế](docs/design.md) và [đối chiếu triển khai](docs/implementation.md).

## Cấu trúc

| Đường dẫn | Nội dung |
|---|---|
| `apps/web` | React, Vite, TypeScript. Giao diện theo vai trò và Socket.IO client. |
| `apps/api` | Express, TypeScript, JWT/RBAC, Socket.IO và truy cập PostgreSQL. |
| `db/migrations` | 18 bảng nghiệp vụ, ràng buộc và chỉ mục. |
| `scripts` | Chạy migration, nạp dữ liệu demo, tạo tài khoản Quản lý ban đầu. |
| `tests` | Kiểm thử tích hợp HTTP, Socket.IO và cơ sở dữ liệu. |
| `.github/workflows` | Kiểm tra kiểu, build, migration và kiểm thử PostgreSQL trên GitHub Actions. |
| `compose.yaml`, `render.yaml`, `vercel.json` | Cấu hình PostgreSQL cục bộ, API và frontend. |

## Chạy cục bộ

Cần Node.js 24, npm và Docker Compose. Nếu đã có PostgreSQL 16, có thể dùng PostgreSQL sẵn có và đặt lại `DATABASE_URL`.

```bash
npm ci --include=dev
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

1. Phục vụ chọn B01, xếp hai khách, thêm Cơm gà và gửi bếp.
2. Bếp mở KDS, chọn **Bắt đầu chế biến** rồi **Hoàn thành**.
3. Phục vụ chọn **Đã phục vụ**.
4. Thu ngân chọn B01, xem trước hóa đơn, xác nhận đã nhận tiền và in.
5. Phục vụ xác nhận **Đã dọn xong**. Bàn quay lại **Trống**.
6. Quản lý xem doanh thu và lập phiếu nhập kho. Bếp lập phiếu xuất trong giới hạn số tồn.

## Kiểm tra

```bash
npm run check
npm run build
npm test
```

Mặc định kiểm thử dùng PostgreSQL nhúng PGlite để chạy migration và luồng tích hợp. GitHub Actions chạy cùng bộ kiểm thử trên dịch vụ PostgreSQL 16 được tạo mới. Để chạy với PostgreSQL riêng, tạo **cơ sở dữ liệu kiểm thử trống**, chạy migration với `DATABASE_URL` trỏ vào đó rồi đặt `TEST_DATABASE_URL` cùng giá trị khi chạy `npm test`. Bộ kiểm thử ghi dữ liệu kiểm thử vào cơ sở dữ liệu chỉ định.

## Triển khai

| Thành phần | Thiết lập |
|---|---|
| PostgreSQL | Tạo cơ sở dữ liệu Supabase hoặc PostgreSQL tương thích có extension `btree_gist`. Chạy `npm run db:migrate` với `DATABASE_URL` dành cho cơ sở dữ liệu triển khai. |
| Tài khoản ban đầu | Chạy `npm run db:bootstrap` cùng `DATABASE_URL`, `BOOTSTRAP_PASSWORD` và, nếu cần, `BOOTSTRAP_USERNAME` / `BOOTSTRAP_FULL_NAME`. |
| API | Dùng cấu hình Render ở thư mục gốc. Khai báo `DATABASE_URL`, `JWT_SECRET` và `WEB_ORIGINS`. Danh sách `WEB_ORIGINS` gồm các origin giao diện, phân cách bằng dấu phẩy. `TRUST_PROXY_HOPS` theo số lớp proxy tin cậy thực tế. |
| Frontend | Dùng cấu hình Vercel ở thư mục gốc. Đặt `VITE_API_URL` bằng origin HTTPS của API, ví dụ `https://api.example.com`, rồi build lại. |

Cấu hình mẫu dành cho một tiến trình API. Các bước triển khai thực tế và chỉ tiêu tải/độ sẵn sàng cần được kiểm tra trên môi trường mục tiêu. Dữ liệu demo dành cho môi trường cục bộ. Tệp `.env` được bỏ qua bởi Git.

## Đưa lên GitHub

Sau khi đã tạo một repo trống trên GitHub và thêm mã nguồn vào repo local:

```bash
git add .
git commit -m "Initialize RestoHub"
git branch -M main
git remote add origin https://github.com/USERNAME/restohub.git
git push -u origin main
```
