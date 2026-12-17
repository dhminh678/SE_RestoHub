# RestoHub

Ứng dụng web quản lý nhà hàng của Nhóm 7, môn Nhập môn Công nghệ Phần mềm. Repository triển khai các luồng vận hành cơ bản cho bốn vai trò: Quản lý, Phục vụ, Bếp/Pha chế và Thu ngân.

## Tài liệu liên quan

- [Tài liệu thiết kế](docs/design.md) và [đối chiếu phạm vi triển khai](docs/implementation.md)
- [Kiến trúc hệ thống](docs/architecture.md)
- [Kiểm kê và điều chỉnh tồn kho](docs/stock-counts.md)
- [Backlog hoàn thiện](docs/RestoHub_Issue_Backlog.md)
- [Quy trình Git của nhóm](docs/git-workflow.md)
- [Hướng dẫn làm việc trong repository](AGENTS.md)

## Cấu trúc repository

| Đường dẫn | Nội dung |
|---|---|
| `apps/web/src` | Frontend React, Vite, TypeScript; giao diện theo vai trò (`admin.tsx`, `service.tsx`, `kitchen.tsx`, `cashier.tsx`, `inventory.tsx`, `vouchers.tsx`), kiểu dữ liệu dùng chung, API client và Socket.IO client. |
| `apps/api/src` | Backend Express, TypeScript, JWT/RBAC, Socket.IO, các module nghiệp vụ và truy cập PostgreSQL. |
| `db/migrations` | Migration tạo lược đồ PostgreSQL, gồm các bảng nghiệp vụ, ràng buộc và chỉ mục. |
| `scripts` | Script migration (`migrate.mjs`), nạp dữ liệu mẫu (`seed.mjs`), tạo tài khoản Quản lý ban đầu (`bootstrap.mjs`) và chạy demo không cần Docker (`demo.mjs`). |
| `tests` | Kiểm thử tích hợp HTTP, Socket.IO và cơ sở dữ liệu: luồng tổng thể (`workflow.test.ts`) cùng các bộ test theo nghiệp vụ (`auth`, `catalog`, `tables`, `orders`, `checkout`, `inventory`, `reports`) và helper `support.ts`. |
| `.github` | Mẫu Issue/PR và GitHub Actions CI kiểm tra TypeScript, build, migration và kiểm thử PostgreSQL 16. |
| `docs` | Tài liệu phân tích, thiết kế, kiến trúc, backlog, triển khai và quy trình Git. |
| `compose.yaml`, `render.yaml`, `vercel.json` | Cấu hình PostgreSQL local, API trên Render và frontend trên Vercel. |

## Yêu cầu môi trường

- Node.js 24.x (theo `.nvmrc` và `engines` trong `package.json`).
- npm đi kèm Node.js.
- Với chế độ PostgreSQL: Docker Compose hoặc PostgreSQL 16 sẵn có.

Tất cả lệnh dưới đây được chạy từ **thư mục gốc repository**, nơi có `package.json` và `package-lock.json`.

Cài dependency:

```bash
npm ci --include=dev
```

Trên PowerShell, có thể dùng `npm.cmd` thay cho `npm` nếu máy đang chặn script `npm.ps1`.

## Chạy cục bộ

### Cách 1: Demo nhanh, không cần Docker hoặc PostgreSQL

Chế độ này dùng PGlite trong bộ nhớ, tự tạo dữ liệu mẫu và khởi động cả API lẫn Vite. Dữ liệu sẽ mất khi tắt tiến trình demo.

```bash
npm run demo
```

Mở <http://localhost:5173>.

Các tài khoản dùng thử gồm `manager`, `waiter`, `chef`, `cashier`. **Cả bốn tài khoản dùng chung mật khẩu ngẫu nhiên được in trong terminal khi chạy `npm run demo`**. Mật khẩu được tạo mới mỗi lần khởi chạy, không phải mật khẩu cố định.

Dữ liệu mẫu gồm các bàn `B01`–`B04`, thực đơn, nguyên liệu và voucher `SALE10`.

### Cách 2: Chạy đầy đủ với PostgreSQL 16

Chế độ này lưu dữ liệu trong PostgreSQL. Có thể dùng PostgreSQL đã cài sẵn hoặc khởi động database bằng Docker Compose.

**1. Chuẩn bị file cấu hình**

Chỉ sao chép tệp mẫu khi chưa có `.env`. Nếu đã có, mở tệp hiện tại và chỉnh các giá trị cần dùng cho PostgreSQL local.

Linux/macOS/Git Bash:

```bash
[ -f .env ] || cp .env.example .env
```

PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Tạo `JWT_SECRET` ngẫu nhiên:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Dán chuỗi vừa tạo vào `JWT_SECRET` trong `.env`. `JWT_SECRET` phải có ít nhất 32 byte. Đặt `SEED_PASSWORD` có ít nhất 12 ký tự và không vượt quá 72 byte (giới hạn đầu vào của bcrypt).

Ví dụ các biến cần có trong `.env`:

```dotenv
DATABASE_URL=postgresql://restohub:restohub@localhost:5432/restohub
JWT_SECRET=THAY_BANG_CHUOI_NGAU_NHIEN_VUA_TAO
PORT=3000
WEB_ORIGINS=http://localhost:5173
TRUST_PROXY_HOPS=0
SEED_PASSWORD=THAY_BANG_MAT_KHAU_DEMO
```

**2. Khởi động PostgreSQL**

Nếu dùng Docker Compose:

```bash
docker compose up -d --wait db
```

Cấu hình mặc định trong `compose.yaml` tạo database `restohub`, user `restohub`, mật khẩu `restohub` và chỉ bind cổng PostgreSQL vào localhost. Nếu dùng PostgreSQL khác, cập nhật `DATABASE_URL` trong `.env`.

**3. Tạo cấu trúc database và dữ liệu demo**

Trước khi chạy các lệnh bên dưới, kiểm tra `DATABASE_URL` trỏ đúng cơ sở dữ liệu. Biến đã đặt trong terminal được ưu tiên hơn giá trị trong `.env`. Trên PowerShell, kiểm tra mà không in chuỗi kết nối:

```powershell
Test-Path Env:DATABASE_URL
```

Nếu kết quả là `True` và bạn muốn dùng giá trị trong `.env`, chạy `Remove-Item Env:DATABASE_URL` trong terminal hiện tại. Trên Linux/macOS/Git Bash, dùng `unset DATABASE_URL` nếu muốn dùng giá trị trong `.env`.

```bash
npm run db:migrate
npm run db:seed
```

`db:seed` tạo các tài khoản `manager`, `waiter`, `chef`, `cashier` cùng dữ liệu mẫu. Tài khoản **được tạo mới** sẽ dùng mật khẩu trong `SEED_PASSWORD`. Nếu username đã tồn tại, seed không ghi đè tài khoản hoặc thay đổi mật khẩu hiện tại của tài khoản đó. Vì vậy, chạy seed lần nữa không đặt lại mật khẩu đã có.

Nếu `manager` đã được tạo trước bằng `npm run db:bootstrap`, tài khoản này tiếp tục dùng mật khẩu bootstrap, không chuyển sang `SEED_PASSWORD`.

**4. Khởi động ứng dụng**

```bash
npm run dev
```

Mở <http://localhost:5173>. Vite chuyển tiếp `/api` và `/socket.io` đến API ở cổng `3000`.

Kiểm tra API:

```bash
curl http://localhost:3000/api/health
```

API hoạt động bình thường khi phản hồi có `status: ok`.

Có thể mở bốn phiên trình duyệt hoặc bốn tab riêng để đăng nhập bằng bốn tài khoản và thử luồng liên vai trò.

### Cách 3: Chạy local, sử dụng database Supabase

Dùng chế độ này khi muốn chạy frontend và API trên máy cá nhân nhưng lưu dữ liệu vào database Supabase. Mọi thao tác tại `localhost` sẽ cập nhật trực tiếp database được khai báo trong `DATABASE_URL`.

> Không đưa URI database, mật khẩu, JWT secret hoặc thông tin đăng nhập thật vào Git, ảnh chụp màn hình hay nội dung chia sẻ công khai.

**1. Chuẩn bị `.env` ở thư mục gốc**

Lấy connection string PostgreSQL từ Supabase, sử dụng URI có TLS theo cấu hình của project. Điền vào `.env`:

```dotenv
DATABASE_URL="THAY_BANG_URI_SUPABASE_CO_TLS"
JWT_SECRET="THAY_BANG_CHUOI_NGAU_NHIEN"
PORT=3000
WEB_ORIGINS=http://localhost:5173
TRUST_PROXY_HOPS=0
VITE_API_URL=
```

Sinh secret ngẫu nhiên bằng lệnh:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Dán kết quả vào `JWT_SECRET`. Secret phải có ít nhất 32 byte.

Kiểm tra `.env` đang được Git bỏ qua:

```powershell
git check-ignore .env
```

Lệnh cần in ra `.env`. Điều này xác nhận file cấu hình được ignore; **không** xóa hoặc bỏ qua quy tắc ignore này.

Nếu cần tạo tài khoản Quản lý từ đầu, bổ sung các biến sau vào `.env`:

```dotenv
BOOTSTRAP_USERNAME=manager
BOOTSTRAP_PASSWORD="MAT_KHAU_QUAN_LY"
BOOTSTRAP_FULL_NAME="Quản lý"
```

`BOOTSTRAP_PASSWORD` phải có ít nhất 12 ký tự và tối đa 72 byte.

**2. Chuẩn bị database và tài khoản (nếu chưa làm trên Supabase)**

Trước khi chạy migration, bootstrap hoặc seed, kiểm tra biến `DATABASE_URL` trong terminal theo hướng dẫn ở Cách 2 để chắc chắn bạn đang thao tác trên đúng cơ sở dữ liệu Supabase.

Chạy migration để tạo cấu trúc bảng:

```powershell
npm.cmd run db:migrate
```

Tạo tài khoản Quản lý ban đầu khi cần:

```powershell
npm.cmd run db:bootstrap
```

Nếu cần tạo thêm tài khoản demo và dữ liệu mẫu, bổ sung `SEED_PASSWORD` vào `.env`, sau đó chạy:

```powershell
npm.cmd run db:seed
```

Lưu ý: `db:bootstrap` và `db:seed` không thay đổi mật khẩu của username đã tồn tại. Nếu tài khoản đã được tạo trên Supabase, hãy sử dụng mật khẩu hiện tại của tài khoản đó.

**3. Chạy API và frontend bằng một lệnh**

Mở PowerShell tại thư mục gốc repository. Để dùng Vite proxy, giữ `VITE_API_URL=` trong `.env` và bỏ giá trị cũ nếu terminal đang có biến này.

```powershell
Remove-Item Env:VITE_API_URL -ErrorAction SilentlyContinue
npm.cmd run dev
```

Chờ terminal hiển thị cả hai thông báo tương tự:

```text
[api] RestoHub API listening on 3000
[web] Local: http://localhost:5173/
```

Mở PowerShell khác và kiểm tra API:

```powershell
Invoke-RestMethod "http://localhost:3000/api/health"
Start-Process "http://localhost:5173"
```

API khỏe trả về `status: ok`. Giữ terminal chạy ứng dụng mở; nhấn `Ctrl+C` để dừng.

**4. Chạy API và frontend riêng khi cần xem lỗi**

Dừng lần chạy trước bằng `Ctrl+C`, sau đó mở hai terminal tại thư mục gốc repository.

Terminal 1 – chạy API và giữ terminal mở:

```powershell
node --env-file=.env --watch --import tsx apps/api/src/server.ts
```

Terminal 2 – kiểm tra API rồi chạy frontend:

```powershell
Invoke-RestMethod "http://localhost:3000/api/health"
Remove-Item Env:VITE_API_URL -ErrorAction SilentlyContinue
npm.cmd run dev:web
```

Mở <http://localhost:5173> và đăng nhập bằng tài khoản đã tạo trên database Supabase.

### Xử lý lỗi đăng nhập và kết nối local

| Dấu hiệu | Cách kiểm tra và xử lý |
|---|---|
| `Unable to connect to the remote server` hoặc `ECONNREFUSED 127.0.0.1:3000` | Kiểm tra terminal API. API cần khởi động và lắng nghe cổng `3000`. Có thể chạy API riêng theo Cách 3 để xem lỗi khởi động. |
| `Set DATABASE_URL and JWT_SECRET (at least 32 bytes)` | Kiểm tra `.env` ở thư mục gốc, bảo đảm `DATABASE_URL` đã được điền và `JWT_SECRET` có ít nhất 32 byte. Lưu file rồi khởi động lại API. |
| Health trả HTTP 503 hoặc `status: unavailable` | API đã chạy nhưng không truy vấn được database. Kiểm tra URI, mật khẩu database, TLS và việc migration đã chạy trên đúng database hay chưa. |
| Health khỏe nhưng giao diện báo không gửi được yêu cầu | Mở F12 → Network, kiểm tra request đăng nhập. Khi chạy local qua Vite proxy, URL cần có dạng `http://localhost:5173/api/auth/login`. Kiểm tra `VITE_API_URL`, `WEB_ORIGINS` và khởi động lại ứng dụng sau khi sửa `.env`. |
| API báo sai tên đăng nhập hoặc mật khẩu | Dùng mật khẩu đã được đặt khi tài khoản được tạo hoặc mật khẩu đã đổi sau đó. Chạy lại seed không đặt lại mật khẩu của username đã tồn tại. |

Có thể kiểm tra sự hiện diện của biến môi trường và độ dài secret mà không in giá trị bí mật:

```powershell
node --env-file=.env -e "console.log({hasDatabaseUrl:!!process.env.DATABASE_URL,jwtSecretBytes:Buffer.byteLength(process.env.JWT_SECRET||''),port:process.env.PORT||3000})"
```

Kết quả mong đợi: `hasDatabaseUrl: true`, `jwtSecretBytes` ít nhất `32` và `port` là `3000`.

## Mở bản online đã triển khai

Mở frontend demo:

```powershell
Start-Process "https://se-resto-hub.vercel.app"
```

Bản online cần frontend Vercel, API Render và database Supabase hoạt động.

- Trên Vercel, `VITE_API_URL` phải trỏ đến **origin HTTPS** của API Render. Đây là biến được dùng khi build frontend; cần build/deploy lại sau khi thay đổi.
- Trên Render, `DATABASE_URL` trỏ đến database Supabase; `JWT_SECRET` có ít nhất 32 byte; `WEB_ORIGINS` chứa origin frontend Vercel được phép, phân cách bằng dấu phẩy.
- `TRUST_PROXY_HOPS` phải khớp số lớp proxy tin cậy của môi trường triển khai. Cấu hình `render.yaml` hiện đặt giá trị `1`.
- API health có thể kiểm tra tại `https://<TEN_DICH_VU>.onrender.com/api/health`.

Khi giao diện báo `Failed to fetch`, kiểm tra API health, giá trị `VITE_API_URL`, `WEB_ORIGINS` và lỗi CORS trong Network của trình duyệt trước khi thử đăng nhập lại.

## Khi VS Code không tìm thấy thư viện hoặc báo lỗi TypeScript

1. Mở đúng thư mục gốc RestoHub, nơi có cả `package.json` và `package-lock.json`.
2. Kiểm tra Node.js bằng `node -v`; phiên bản cần là Node.js 24.
3. Cài dependency và chạy kiểm tra:

   ```bash
   npm ci --include=dev
   npm run check
   ```

4. Nếu PowerShell chặn `npm.ps1`, dùng:

   ```powershell
   npm.cmd ci --include=dev
   npm.cmd run check
   ```

5. Nếu lệnh kiểm tra đã thành công nhưng VS Code vẫn hiển thị lỗi cũ, mở một file TypeScript, chọn **TypeScript: Select TypeScript Version → Use Workspace Version**, rồi chạy **TypeScript: Restart TS Server** trong Command Palette.

`npm run check` kiểm tra TypeScript của API, frontend và bộ kiểm thử.

## Luồng demo liên vai trò

1. **Phục vụ:** chọn bàn `B01`, xếp hai khách, thêm món Cơm gà và gửi bếp.
2. **Bếp:** mở KDS, chọn **Bắt đầu chế biến**, sau đó chọn **Hoàn thành**.
3. **Phục vụ:** xác nhận món **Đã phục vụ**.
4. **Thu ngân** chọn `B01`, xem trước hóa đơn và xác nhận đã nhận tiền. Khi chạy `npm run demo`, có thể thử voucher `SALE10`. Bấm **In hóa đơn** để mở hộp thoại của trình duyệt, rồi chọn **Lưu dưới dạng PDF** nếu cần. Để in lại, vào **Hóa đơn đã thanh toán → Tra cứu → Xem hóa đơn → In hóa đơn**. Xem [phạm vi triển khai in hóa đơn](docs/implementation.md).
5. **Phục vụ:** xác nhận **Đã dọn xong**. Bàn quay lại trạng thái **Trống**.
6. **Quản lý:** xem doanh thu và lập phiếu nhập kho. **Bếp:** lập phiếu xuất kho trong giới hạn số tồn.

Tên món và dữ liệu có thể khác nhau giữa `npm run demo` và `npm run db:seed`; hãy chọn món hiện có trong thực đơn khi thực hiện kịch bản.

Nếu xếp nhầm bàn hoặc khách rời đi trước khi dùng dịch vụ, Phục vụ/Quản lý mở chi tiết bàn → **Trả bàn về trống** → nhập lý do và xác nhận. Chỉ được trả khi chưa có món hoặc mọi món đã hủy; nếu có món nháp phải đồng ý bỏ nháp. Không tạo hóa đơn. Xem [quy tắc trả bàn và migration](docs/table-release.md).

## Kiểm tra và kiểm thử

Chạy từ thư mục gốc:

```bash
npm run check
npm run build
npm test
```

- `npm run check`: kiểm tra TypeScript cho API, frontend và tests.
- `npm run build`: build API và frontend.
- `npm test`: chạy toàn bộ `tests/*.test.ts`, tối đa hai tiến trình đồng thời để giới hạn bộ nhớ PGlite, gồm kiểm thử tổng thể (`workflow.test.ts`) và các bộ test theo nghiệp vụ (`auth`, `catalog`, `tables`, `orders`, `checkout`, `inventory`, `reports`).

Kiểm thử giao diện đăng nhập nằm trong `tests/login-ui.test.ts` và cũng chạy trong `npm test`/CI. Để chạy riêng, dùng `npm run test:login-ui`. Bộ test dùng JSDOM để thao tác form React và API thật từ `setupTestApp`, kiểm tra bốn role, sai mật khẩu, role do backend trả về, khởi tạo lại ứng dụng với session còn lưu, đăng xuất và việc không tự focus ô nhập. Kiểm thử DOM không thay thế việc kiểm tra bố cục và bàn phím trên thiết bị thật.

Mặc định, bộ test dùng PGlite để tạo database nhúng, áp dụng migration và chạy kiểm thử tích hợp. GitHub Actions chạy bộ kiểm thử trên PostgreSQL 16 trong database kiểm thử được tạo riêng cho CI.

**Chạy test với PostgreSQL riêng (tùy chọn):**

Tạo một database kiểm thử trống, sau đó đặt `TEST_DATABASE_URL` trỏ đến database đó khi chạy test:

Linux/macOS/Git Bash:

```bash
TEST_DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/TEST_DATABASE" npm test
```

PowerShell:

```powershell
$env:TEST_DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/TEST_DATABASE"
npm.cmd test
```

`tests/support.ts` tự tạo schema riêng cho mỗi lần khởi tạo môi trường kiểm thử, áp dụng cấu trúc cần thiết và xóa schema đó sau khi test kết thúc. User PostgreSQL cần quyền tạo schema và extension `btree_gist` nếu extension chưa tồn tại. **Không trỏ `TEST_DATABASE_URL` đến database production hoặc database đang chứa dữ liệu cần giữ.** Không cần chạy `npm run db:migrate` trước khi chạy test theo cách này.

## Triển khai

| Thành phần | Thiết lập |
|---|---|
| PostgreSQL | Tạo database Supabase hoặc PostgreSQL tương thích có extension `btree_gist`. Chạy `npm run db:migrate` với `DATABASE_URL` của database triển khai. |
| Lưu trữ ảnh thực đơn và nguyên liệu | Tạo bucket (ví dụ `menu-images`) trong **Supabase → Storage → New bucket** và bật **Public bucket** (hoặc cấu hình policy đọc công khai `SELECT` trên bucket) để trình duyệt tải được ảnh qua URL. Ảnh món ăn lưu ở gốc bucket, còn ảnh nguyên liệu lưu trong thư mục `ingredients/` của cùng bucket. Lấy `Project URL` (`SUPABASE_URL`) và khóa `service_role` (`SUPABASE_SERVICE_ROLE_KEY`) tại **Project Settings → API**, rồi khai báo cùng `SUPABASE_STORAGE_BUCKET` ở biến môi trường backend trên Render (tuyệt đối không đưa `service_role` vào frontend hoặc Git). |
| Tài khoản Quản lý ban đầu | Chạy `npm run db:bootstrap` với `DATABASE_URL` và `BOOTSTRAP_PASSWORD`; có thể đặt thêm `BOOTSTRAP_USERNAME` và `BOOTSTRAP_FULL_NAME`. Mật khẩu dài ít nhất 12 ký tự và tối đa 72 byte. |
| API | Dùng cấu hình Render ở thư mục gốc (`render.yaml`). Khai báo `DATABASE_URL`, `JWT_SECRET`, `WEB_ORIGINS`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` và `TRUST_PROXY_HOPS` phù hợp môi trường. `WEB_ORIGINS` là danh sách origin frontend, phân cách bằng dấu phẩy. |
| Frontend | Dùng cấu hình Vercel ở thư mục gốc (`vercel.json`). Đặt `VITE_API_URL` bằng origin HTTPS của API, ví dụ `https://api.example.com`, rồi build lại frontend. |

Cấu hình triển khai hiện hướng đến một tiến trình API. Tải, độ sẵn sàng, hành vi cold start và khả năng chịu lỗi cần được kiểm tra trên môi trường mục tiêu. Dữ liệu và tài khoản demo chỉ dành cho môi trường demo/local. File `.env` không được commit vào Git.
