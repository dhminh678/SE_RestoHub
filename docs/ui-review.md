# Đối chiếu UI RH-04 — Issue #5

Phần UI theo prototype đã được commit và push vào PR #17 tại `de40106d2ddabdeb19989a0d4f4a322512e3d741`. Tài liệu mô tả phần đang được review; không phải gói UI chỉ có Login hoặc đang chờ áp dụng.
Nguồn yêu cầu là mục 5.1–5.2 trong `docs/analysis.md` và review RH-04 của nhóm trưởng tại PR #17, review `6167790032`.

## Chuẩn thiết kế

Xanh–kem là giao diện ban đầu của repo, không phải yêu cầu giữ màu. Bản sửa dùng nền `#f8fafc`, bề mặt trắng, chữ `#0f172a`, xanh dương `#2563eb`, viền `#dfe7f2` và font Inter có hỗ trợ tiếng Việt. Font được phục vụ nội bộ; giấy phép OFL nằm tại `apps/web/public/fonts/Inter-LICENSE.txt`.

Bố cục, vị trí logo, navigation, thứ bậc chữ, card, tab và bảng được đối chiếu với ảnh prototype. Dữ liệu món, hóa đơn và thời gian là dữ liệu thật từ API hoặc dữ liệu seed kiểm thử; không chép số minh họa của Figma vào UI.

## Sáu màn hình

| Màn hình | Ảnh mẫu | Ảnh bản sửa | Điểm đã chỉnh |
|---|---|---|---|
| Login | [Mẫu](screenshots/issue5/reference/login.png) | [1440](screenshots/issue5/prototype/login-1440.png), [1024](screenshots/issue5/prototype/login-1024.png), [390](screenshots/issue5/prototype/login-390.png) | Nền sáng, card trắng lớn, logo, lời chào, typography, form và nút xanh dương. Giữ xác thực username/password theo review. |
| Dashboard & Menu | [Mẫu](screenshots/issue5/reference/dashboard.png) | [Dashboard](screenshots/issue5/prototype/dashboard-1440.png), [Thực đơn](screenshots/issue5/prototype/menu-1440.png) | Sidebar chứa logo, điều hướng và tài khoản phía dưới; header trắng; 4 KPI có icon; biểu đồ bên trái và món bán chạy bên phải. Bộ lọc và bảng chi tiết được thu gọn khi chưa cần dùng. |
| Inventory | [Mẫu](screenshots/issue5/reference/inventory.png) | [1440](screenshots/issue5/prototype/inventory-1440.png), [390](screenshots/issue5/prototype/inventory-390.png) | Tab gạch chân, tìm kiếm, dải thống kê, các cột Mã/Tên/Đơn vị/Tồn/Đơn giá/Trạng thái. Kiểm kê và ngưỡng an toàn nằm trong phần mở rộng. |
| Waiter | [Mẫu](screenshots/issue5/reference/tables.png) | [Sơ đồ bàn](screenshots/issue5/prototype/tables-390.png), [Gọi món](screenshots/issue5/prototype/order-390.png) | Header gọn có tên màn và avatar, bộ lọc, lưới 2 cột, màu trạng thái xanh lá/xanh dương/cam/tím, navigation dưới. Thanh Gửi bếp ở trên navigation và tính vùng bàn phím. |
| KDS | [Mẫu](screenshots/issue5/reference/kds.png) | [1024](screenshots/issue5/prototype/kds-1024.png), [390](screenshots/issue5/prototype/kds-390.png) | Header sáng, số dòng chờ thật và nút xuất kho; tab phân hệ gạch chân; 3 cột có scroll riêng, card bàn xanh, số lượng, ghi chú vàng, thời gian chờ từ sent_at, nút bắt đầu xanh dương/hoàn thành xanh lá. |
| POS | [Mẫu](screenshots/issue5/reference/pos.png) | [1440](screenshots/issue5/prototype/pos-1440.png), [Có báo giá](screenshots/issue5/prototype/pos-preview-1440.png), [390](screenshots/issue5/prototype/pos-390.png) | Thanh toán/Tra cứu trong header; danh sách bàn trái, hóa đơn phải; dòng món đã lưu xuất hiện khi chọn bàn, khu vực giảm giá và tổng tiền nằm cuối hóa đơn. Chỉ xác nhận sau báo giá hợp lệ. |

## Các khác biệt liên quan đến nghiệp vụ/dữ liệu

| Khác biệt | Cách xử lý |
|---|---|
| Mockup Login cũ có 4 thẻ vai trò. | Theo mục 2.1 của review: dùng username/password, lấy role từ backend. Chưa sửa tệp Figma trực tuyến. |
| API nguyên liệu chưa có ảnh hoặc giá vốn chuẩn. | Giữ thumbnail fallback và hiển thị `—` cho đơn giá/giá trị tồn. Không tự lấy giá nhập cuối làm giá vốn hay tạo URL ảnh giả. |
| API top món trả số lượng, chưa trả doanh thu từng món. | Hiển thị tên và số phần thật. KPI so sánh lấy báo cáo kỳ trước; công suất bàn lấy tổng số bàn thật qua endpoint hiện có. |
| API chưa có trường khu chế biến hoặc hàng đợi yêu cầu sửa/hủy hai chiều. | Lọc theo nhóm món thật; không suy ra Bếp/Pha chế từ tên và không hiện số yêu cầu giả. |
| POS mẫu có nút sửa số lượng. | Giữ phân quyền hiện có: Thu ngân xem món đã lưu; sửa món qua Phục vụ. Không cho phép sửa hóa đơn đã thanh toán. |
| Mẫu POS có nút in khi chưa thanh toán. | Vị trí nút được giữ, nhưng chỉ cho in hóa đơn đã lưu sau thanh toán. Báo giá và request_id vẫn được kiểm tra như trước. |

Các điểm này vẫn cần reviewer xác nhận; không coi ảnh chụp hoặc kết quả CI là quyết định chấp nhận thay nhóm.

## Phạm vi với Issue #8 và #11

- PR #17 hoàn thiện bố cục/UI, các trạng thái tải/rỗng/lỗi và hiển thị thời gian chờ cơ bản lấy từ `sent_at`. Việc này không có nghĩa đã hoàn thành Issue #8.
- Issue #8 tiếp tục theo dõi bộ đếm/thời gian chờ đầy đủ, âm báo tối đa một lần cho mỗi đơn mới, tự đưa đơn mới vào vùng nhìn và đồng bộ hàng đợi sau reconnect.
- Issue #11 tiếp tục theo dõi phương án máy in/bản xem trước, khổ giấy và các ca hủy hộp thoại, mất kết nối, hết giấy hoặc in lại. PR #17 giữ thao tác in cơ bản từ hóa đơn đã lưu.

## Sửa P2 — Empty của KDS

Khi toàn bộ queue rỗng, chỉ hiển thị thông báo chung “Chưa có món chờ xử lý.” từ `DataState`; giữ ba cột và số lượng nhưng không lặp “Chưa có món.” trong từng cột.
Khi queue có dữ liệu, cột không có món vẫn hiển thị Empty riêng; bộ lọc nhóm món vẫn hoạt động.
Hai test hồi quy kiểm tra queue rỗng, cột rỗng khi queue có dữ liệu và trường hợp lọc nhóm không có món.

## Sửa P2 — Khóa chọn bàn trong lúc xác nhận thanh toán

`Cashier` giữ trạng thái `checkoutBusy`; `Checkout` bật trạng thái ngay trước request xác nhận và luôn trả lại trạng thái trong `finally`. Nút chọn bàn có cả `disabled` và guard trong `onClick`; nút mở hóa đơn lịch sử cũng bị khóa trong lúc request đang chạy. `visitRef` được cập nhật cùng mọi lần đổi/xóa lựa chọn; callback nhận rõ `paidVisit` và chỉ đổi UI nếu `visitRef.current === paidVisit`. Nếu một yêu cầu tra cứu đã chạy từ trước đổi lựa chọn, callback checkout cũ không ghi đè hóa đơn mới đang xem. Khi request bị từ chối, mở lại các nút và giữ dữ liệu để xem lại báo giá. Cơ chế báo giá và gửi lại cùng `request_id` giữ nguyên.

Ba test mới trong `tests/cashier-ui.test.ts` kiểm tra khóa chuyển B01 sang B02 khi request đang chờ, mở đúng hóa đơn sau thành công, mở khóa/giữ tiền khách đưa sau khi báo giá bị từ chối và bỏ qua callback checkout cũ sau khi một request tra cứu đồng thời đổi lựa chọn. Hai test đầu đã thất bại trên mã gốc vì nút B02 chưa bị khóa. Test thứ ba đã thất bại trên bản chỉ khóa nút (49 test) vì callback cũ ghi đè hóa đơn B04 đang xem, sau đó đạt khi thêm guard bằng `visitRef`.

## Sửa P3 — Trạng thái bộ đếm KDS khi tải lỗi

Header KDS dùng cùng thứ tự trạng thái với `DataState`: chưa tải/đang tải → “Đang tải món chờ…”; tải lỗi → “Không tải được số món”; tải thành công → số dòng món khác `DONE`. Khi Làm mới bị lỗi sau lần tải thành công, lỗi được ưu tiên trước giá trị queue cũ; không hiển thị số cũ như dữ liệu còn hợp lệ. Nút Thử lại của `DataState` giữ nguyên.

Một test hồi quy mới trong `tests/workspace-ui.test.ts` giữ request để kiểm tra trạng thái tải, trả HTTP 500 để kiểm tra lỗi và nút Thử lại, phục hồi bằng API thật, rồi lặp lại luồng Làm mới → lỗi với queue cũ đã có dữ liệu. Test thất bại đúng thông báo “Đang tải món chờ…” trên mã trước sửa và đạt sau sửa.

## Sửa P2 — Giữ `request_id` và trạng thái `uncertain` theo `visit` tại `Cashier`

`Cashier` lưu trạng thái giao dịch chưa xác định kết quả (`uncertainByVisit` theo từng `visit`: `request_id`, `quote_key`, payload xác nhận, `preview`, các trường form và `confirmPending`), đồng thời vẫn giữ bàn trong danh sách chọn kể cả khi `TABLE_UPDATED_EVENT` đã cập nhật trạng thái bàn sau commit ở backend. Khi chọn lại bàn đó, `Checkout` khôi phục nguyên trạng thái và bỏ qua invalidation theo `refresh` khi đang `uncertain`; chỉ xóa trạng thái khi thanh toán/tra lại thành công hoặc gặp lỗi `< 500`.

Test thứ tư trong `tests/cashier-ui.test.ts` giả lập backend đã ghi hóa đơn nhưng response đầu bị mất, chuyển sang B02 để `Checkout` B01 bị unmount, quay lại B01 và thử xác nhận lại — xác nhận hai lần gửi dùng chung `request_id`, `quote_key` và payload, không gọi lại `invoice-preview` và DB chỉ có 1 hóa đơn.

Test thứ năm trong `tests/cashier-ui.test.ts` nhấn `Làm mới` sau khi mất phản hồi để tải lại `/api/tables` khi B01 đã chuyển sang `CLEANING` trên backend, xác nhận B01 vẫn hiển thị trong danh sách từ `uncertainByVisit` với trạng thái chờ xác nhận lại, chuyển sang B02 rồi quay lại B01 và thử xác nhận thành công với đúng 1 hóa đơn trong DB.

## Sửa P2 — Đứt body JSON, HTTP 408 và chồng lấn header POS

- `apps/web/src/api.ts`: chỉ bỏ qua lỗi parse JSON khi `!response.ok`; khi `response.ok` (và khác `204`) thì `await response.json()` phải giữ nguyên lỗi stream/JSON để không trả về `null` như đã thành công. `Checkout` kiểm tra thêm hóa đơn trả về có `id` hợp lệ trước khi xóa `uncertainByVisit`.
- `apps/web/src/cashier.tsx`: loại trừ `error.status !== 408` khỏi nhánh từ chối dứt khoát `< 500`, giúp HTTP `408` timeout giữ trạng thái `uncertain` cùng `request_id`, `quote_key`, `preview` và `confirmPending`.
- `apps/web/src/style.css`: bỏ `position: absolute` của `.app-cashier .workspace-header-slot` và tách `margin-left: auto` khỏi `.app-cashier .account` để tab `Thanh toán` / `Tra cứu hóa đơn` nằm giữa dòng và không đè lên `.workspace-status` (chấm kết nối và nút `Làm mới`); ở `<= 700px` dùng `flex-wrap: wrap` đưa thanh tab xuống hàng thứ hai không chồng chéo.
- Hai test mới (thứ 6 và thứ 7) trong `tests/cashier-ui.test.ts` kiểm tra đứt body JSON sau phản hồi `201` và HTTP `408`, sau đó chuyển B01 → B02 → B01 và thử xác nhận lại vẫn giữ cùng `request_id`, `quote_key`, payload và chỉ có 1 hóa đơn trong DB.

## Kiểm chứng

- `npm run check` và `npm run build`: đạt trên Linux, Node.js 24.
- CI `verify` trên GitHub Actions (PostgreSQL 16) tại `013b63c` (52/52) và `cc15a91` (53/53): `npm run check`, `npm run build`, `npm run db:migrate` và `npm test` đều đạt; Vercel Preview thành công.
- `npm test` với PostgreSQL 16.16 thật trên Linux: 51/51 đạt sau khi thêm test P3 bộ đếm KDS; số dòng và SHA-256 toàn bộ bảng public giữ nguyên; không còn schema test. Bản P2 checkout trước đó đã đạt 50/50; bản P2 Empty của KDS đã đạt 47/47.
- Có kiểm tra thêm công suất bàn thật và hiển thị dòng món/tạm tính trước báo giá; xác nhận thanh toán vẫn bị khóa khi chưa có báo giá.
- Chromium 1440×900 với API thật và PGlite riêng: giữ request checkout B01, thử bấm B02 và mở hóa đơn lịch sử; các nút bị khóa, response mở đúng hóa đơn B01 rồi cho chọn B02. Kiểm tra thêm request tra cứu đã chạy từ trước: callback checkout B02 không ghi đè hóa đơn B04 mới đang xem. Không tạo hóa đơn trùng, không có lỗi JavaScript chưa xử lý hoặc tràn ngang toàn trang.
- Chromium với API thật và PGlite riêng: 6 màn hình ở kích thước mục tiêu; Login tại 1440/1024/390; các màn Inventory/KDS/POS ở 390; không tràn ngang toàn trang, không lỗi JavaScript chưa xử lý, thanh Gửi bếp không đè navigation.
- Chromium với API thật và PGlite riêng: KDS 1024×768 gặp HTTP 500 hiển thị đúng lỗi bộ đếm và Thử lại phục hồi số thật; 1440×900 kiểm tra thêm Làm mới có queue cũ → đang tải → lỗi → Thử lại thành công. Không có lỗi JavaScript chưa xử lý hoặc tràn ngang trang.
- Windows: bản UI `de40106` đã đạt 45/45 test PostgreSQL 16.16 và npm audit; bằng chứng lịch sử ở phần bên dưới.
- Windows (bản sửa P2 Empty của KDS, `0468ddb`): 47/47 test đạt trên PostgreSQL 16.16.
- Windows (bản sửa P2 checkout, `fc82a89`): check, build và 50/50 test đạt trên PostgreSQL 16.16.
- Windows (bản sửa P3 KDS, `a025b46`): check, build và 51/51 test đạt trên PostgreSQL 16.16.
- Windows (bản sửa P2 giữ `request_id`, `013b63c`): check, build và 52/52 test đạt trên PGlite (CI PostgreSQL 16 đạt).
- Windows (bổ sung test nhánh `Làm mới`, `cc15a91`): check, build và 53/53 test đạt trên PGlite (CI PostgreSQL 16 đạt).
- Windows (bản sửa 3 P2 sau `cc15a91`): `npm run check`, `npm run build` và 55/55 test đạt trên PGlite; kiểm tra trực tiếp trên trình duyệt với `npm run demo` ở 1440×900 (khoảng hở ngang giữa `.workspace-header-slot` và `.workspace-status` đạt 349 px, click thật nút `Làm mới` gọi đúng API và không đổi tab, 0 lỗi console, không tràn ngang) và 390×844 (thanh tab xuống hàng 2 gọn gàng, không tràn ngang).
- Chưa thử bàn phím ảo Android/iOS thật.
- Package manifest và lockfile giữ nguyên từ adfd8d9; ws vẫn 8.23.1.

Các ảnh trong `windows/`, `final/` và các PNG ở thư mục issue5 gốc là bằng chứng các vòng trước. Ảnh hiện hành của bản sửa theo prototype nằm trong `prototype/`.

Giữ `Refs #5`; chỉ chuyển `Closes #5` khi nhóm trưởng đã duyệt đối chiếu.

## Xác nhận bản prototype trên Windows — de40106, 04/12/2026

Đây là lần xác nhận UI trước bản sửa P2 Empty. Trung đã áp dụng bản vá trên nhánh `feat/5-login-layout`, base `adfd8d9`, sau đó commit thành `de40106`, và cung cấp output kiểm tra trực tiếp:

- `npm run check`: đạt.
- `npm run build`: đạt, 71 module; CSS `index-B8XcPGBx.css`, JS `index-DWgCDLye.js`.
- PostgreSQL 16.16 thật, có `TEST_DATABASE_URL`, không dùng PGlite fallback: 45/45 test đạt.
- Script xác nhận giữ nguyên 4 tài khoản trong `public.employees` và không còn schema test.
- `npm audit`: 0 vulnerabilities.
- Cơ sở dữ liệu kiểm thử riêng được giữ cục bộ: `restohub_issue5_20261204_004042_49bb071b`.

### Ảnh người dùng cung cấp

| Màn hình | Ảnh Windows | Nội dung trực tiếp quan sát được |
|---|---|---|
| Quản lý — 1440×900 | [Dashboard](screenshots/issue5/prototype/windows/manager-dashboard.webp) | Header trắng, sidebar có logo/tài khoản, 4 KPI; doanh thu 160.000đ, 1 hóa đơn, bình quân 160.000đ, 1/4 bàn và 25% công suất; biểu đồ và món bán chạy. |
| Thu ngân — 1440×900 | [POS](screenshots/issue5/prototype/windows/cashier-pos.webp) | Navigation trong header, danh sách bàn trái và chi tiết phải; B01 có Bò lúc lắc 95.000đ. Đây là trạng thái tạm tính trước báo giá, nút xác nhận bị khóa đúng trạng thái. |
| Phục vụ — 390×844 | [Sơ đồ bàn](screenshots/issue5/prototype/windows/waiter-tables.webp) | Header, bộ lọc, 2 cột thẻ bàn và navigation dưới; 4 bàn Trống; có thông báo món đã xong và xác nhận chuyển bàn về Trống. |
| Bếp — 1024×768 | [KDS rỗng](screenshots/issue5/prototype/windows/kitchen-empty.webp) | Header kết nối, nút xuất kho, tab phân hệ, nhóm món và 3 cột trạng thái. Ảnh chụp trước bản sửa P2 Empty, chỉ ghi lại bố cục cũ; số lượng thông báo sau sửa được kiểm tra bằng hai test hồi quy. Ảnh có thẻ món nằm ở bộ ảnh Chromium phía trên. |

Kích thước trong tên ảnh là viewport do người dùng cung cấp; số pixel tệp ảnh có thể khác do tỉ lệ hiển thị. Các ảnh được chụp tại các thời điểm khác nhau trong demo nên không dùng để đối soát số bàn/doanh thu giữa các ảnh.

Các khác biệt dữ liệu/luồng xác thực trong bảng đối chiếu vẫn cần reviewer xem xét. CI cho commit mới cần kiểm tra sau khi commit/push; không dùng kết quả CI của `adfd8d9` để xác nhận mã UI mới.
