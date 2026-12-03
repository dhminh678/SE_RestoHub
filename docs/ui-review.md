# Đối chiếu giao diện RH-04 — issue #5

Đã đối chiếu [review RH-04 của trưởng nhóm](https://github.com/dhminh678/SE_RestoHub/pull/17#pullrequestreview-6167790032). PR trên GitHub ở `1c11a20` mới có login; phần dưới mô tả mã hoàn thiện UI được bàn giao bổ sung, cần áp dụng và push vào cùng PR #17.

Phạm vi của PR #17: hoàn thiện bố cục và các trạng thái giao diện. Bộ đếm/âm báo KDS thuộc #8; xác minh khổ in và in lại thuộc #11, được xử lý trong các PR riêng.

Ảnh tham chiếu được trích nguyên từ mục 5.2 của [tài liệu phân tích](analysis.md). Ảnh ứng dụng được chụp trên Chromium với API và PostgreSQL 16.16 thật, dùng dữ liệu kiểm thử riêng. Tên món, số tiền và số lượng trong ảnh là dữ liệu kiểm thử, không phải dữ liệu nhà hàng.

## Sáu bản mẫu

| Bản mẫu | Ảnh tham chiếu | Ảnh ứng dụng | Kích thước và kết quả |
|---|---|---|---|
| Đăng nhập | [Bản mẫu](screenshots/issue5/reference/login.png) | [Desktop](screenshots/issue5/login-desktop.png), [Tablet](screenshots/issue5/login-tablet.png), [Điện thoại](screenshots/issue5/login-mobile.png) | 1440×900, 1024×768, 390×844; form không tràn, không tự focus. |
| Tổng quan Quản lý | [Bản mẫu](screenshots/issue5/reference/dashboard.png) | [Ứng dụng](screenshots/issue5/manager-dashboard.png) | 1440×900; thanh điều hướng bên trái, chỉ số thật, biểu đồ doanh thu và món bán chạy. |
| Kho | [Bản mẫu](screenshots/issue5/reference/inventory.png) | [Ứng dụng](screenshots/issue5/manager-inventory.png) | 1440×900; ba tab Tồn kho/Nhập kho/Xuất kho, tìm kiếm, tồn thấp, bảng cuộn trong vùng riêng. |
| Bàn và gọi món | [Bản mẫu](screenshots/issue5/reference/tables.png) | [Sơ đồ bàn](screenshots/issue5/waiter-tables.png), [Gọi món](screenshots/issue5/waiter-order.png) | 390×844; bàn hai cột, bộ lọc cuộn ngang, ba mục điều hướng dưới, màn chi tiết riêng và thanh Gửi bếp cố định phía trên thanh điều hướng. |
| KDS | [Bản mẫu](screenshots/issue5/reference/kds.png) | [Ứng dụng](screenshots/issue5/kitchen-kds.png) | 1024×768; ba cột tiến độ, số lượng/ghi chú, nút thao tác cao tối thiểu 48px. |
| POS Thu ngân | [Bản mẫu](screenshots/issue5/reference/pos.png) | [Ứng dụng](screenshots/issue5/cashier-pos.png) | 1440×900; danh sách bàn bên trái, chi tiết món/báo giá/thu tiền bên phải. |

Ảnh bổ sung: [Thực đơn](screenshots/issue5/manager-menu.png), [Đặt bàn](screenshots/issue5/waiter-bookings.png), [Tài khoản](screenshots/issue5/waiter-account.png). Kho và POS cũng đã được kiểm tra không tràn ngang toàn trang ở 1024×768 và 390×844; bảng dài có vùng cuộn riêng.

## Điểm khác biệt và quyết định

| Khác biệt với bản mẫu | Cách xử lý trong PR | Trạng thái |
|---|---|---|
| Bản mẫu dùng màu xanh dương. | Giữ xanh lá/kem và màu tiêu đề cũ theo yêu cầu của người phụ trách; giữ logo đã cập nhật ở PR #17. | Đã áp dụng theo yêu cầu; nhóm xác nhận khi review. |
| Bản mẫu có chọn vai trò trước đăng nhập. | Bỏ bộ chọn theo góp ý review. Vai trò và phân hệ lấy từ phiên API trả về. | Đã sửa và có kiểm thử. |
| Bản mẫu Kho có tổng giá trị tồn. | Giữ đúng ô Giá trị tồn kho nhưng hiển thị chưa có giá vốn; cột Giá vốn chưa có dữ liệu. API chưa cung cấp giá vốn chuẩn để định giá, không lấy tùy tiện giá nhập cuối hay điền số mẫu. Ảnh nguyên liệu dùng chữ cái đầu làm fallback, không tạo URL giả. | Nhóm xác nhận nhãn/thông tin thay thế khi review. |
| Tổng quan mẫu có tỷ lệ tăng/giảm, công suất bàn và doanh thu từng món bán chạy. | API báo cáo hiện chưa trả so sánh kỳ trước, tổng số bàn hoặc doanh thu từng món. Giữ số liệu thực có: doanh thu, hóa đơn, trung bình hóa đơn, số bàn đang phục vụ và lượng món bán; không điền số minh họa. | Nhóm xác nhận phần thông tin rút gọn khi review. |
| Bản mẫu POS có thao tác sửa món trực tiếp. | Giữ quyền Thu ngân theo API; sửa món qua Phục vụ. POS xem trước và xác nhận lại báo giá khi dữ liệu thay đổi. | Nhóm xác nhận bố cục khi review; không đổi phân quyền. |
| Bản mẫu có Bếp/Pha chế và số yêu cầu sửa/hủy. | Hiển thị bộ lọc theo nhóm món thật từ danh mục. API chưa có trường khu chế biến hoặc luồng yêu cầu sửa/hủy hai chiều; không suy đoán từ tên món, không hiện bộ đếm 0 giả. | Nhóm chốt hợp đồng dữ liệu nếu cần tách khu riêng. |
| Bộ đếm và âm báo ở KDS; khổ in hóa đơn. | PR này mới chuẩn hóa bố cục. Các hành vi thuộc issue #8 và #11. | Theo dõi trong PR riêng. |

Các điểm cần nhóm xác nhận được ghi rõ ở đây; chưa coi là quyết định chấp nhận của cả nhóm. Dùng `Refs #5` trong PR cho đến khi việc đối chiếu được reviewer xác nhận.

## Kiểm chứng

- `npm run check` và `npm run build`: đạt.
- `npm test` với `TEST_DATABASE_URL` trỏ PostgreSQL 16.16: 45/45 kiểm thử đạt. Chạy migration và seed trước; toàn bộ bảng `public` giữ nguyên số dòng và SHA-256 nội dung sau test; không còn schema test.
- `tests/login-ui.test.ts`: bốn vai trò, sai mật khẩu, role theo API, khởi tạo lại ứng dụng với session, đăng xuất và không autofocus.
- `tests/review-ui.test.ts`: ba mục điều hướng Phục vụ, chi tiết riêng, giữ phiếu khi chuyển mục/quay lại, lỗi trùng lịch giữ form đặt bàn, xuất kho trực tiếp từ KDS và chuyển mục POS giữ số tiền nhập.
- `tests/workspace-ui.test.ts`: số liệu báo cáo thật; lọc món/bàn; tải/lỗi/thử lại; giữ dữ liệu khi lỗi lưu món, gửi bếp hoặc xuất quá tồn; cập nhật trạng thái KDS; hết phiên.
- POS: API từ chối báo giá cũ khi món thay đổi; giữ số tiền đã nhập để tính lại. Khi server đã lưu thanh toán nhưng phản hồi bị mất, gửi lại cùng payload và `request_id`, chỉ có một hóa đơn.
- Chromium với API/PostgreSQL thật: đăng nhập từng vai trò, thêm món/tăng số lượng/ghi chú/gửi bếp trên điện thoại, cập nhật món trên tablet, xem báo giá và tiền thối lại trên desktop; không có lỗi JavaScript chưa được xử lý. Thanh Gửi bếp không đè thanh điều hướng; đã mô phỏng visual viewport có bàn phím phủ và blur để kiểm tra vị trí không nhảy. Chưa thử bàn phím ảo Android/iOS thật.
- [Bản in hóa đơn cơ bản](screenshots/issue5/base-invoice-print.pdf): kiểm tra in trình duyệt vẫn hoạt động sau khi đổi bố cục POS; khổ 80/58 mm và các ca in lại thuộc #11.

## Reviewer kiểm tra lại

1. Chạy dự án theo README với Node.js 24 và PostgreSQL 16. Tạo dữ liệu demo hoặc dùng cơ sở dữ liệu kiểm thử riêng.
2. Đăng nhập Quản lý ở 1440×900; mở Tổng quan, Thực đơn, Kho. Thử bộ lọc không có kết quả và lưu dữ liệu không hợp lệ; nội dung form phải được giữ.
3. Đăng nhập Phục vụ ở 390×844; chọn bàn, xếp khách/đặt bàn theo quyền, thêm món, tăng/giảm, nhập ghi chú và gửi bếp. Tắt mạng khi gửi rồi thử lại cùng phiếu.
4. Đăng nhập Bếp ở 1024×768; kiểm tra ba cột, ghi chú và chuyển món Mới → Đang chế biến → Hoàn thành.
5. Đăng nhập Thu ngân ở 1440×900; chọn bàn, xem tiền thanh toán, nhập tiền khách đưa. Sửa món từ Phục vụ rồi xác nhận: API phải yêu cầu xem lại báo giá. Thanh toán xong mở lại hóa đơn đã lưu.
6. So sánh các ảnh ở bảng trên, xác nhận hoặc yêu cầu sửa từng khác biệt trước khi đóng #5.


## Đối chiếu cụ thể với comment review

| Mục review | Kết quả triển khai | Còn cần xác nhận |
|---|---|---|
| 2.1 Login | Giữ role từ API; cập nhật mục 5.2.1 trong analysis và ảnh login ở ba kích thước. | Người quản lý tệp Figma cập nhật mockup trực tuyến; chưa có tệp Figma edit để sửa từ đây. |
| 2.2 Dashboard/Menu | Sidebar, bốn KPI thật, biểu đồ đường, món bán chạy; trang quản lý món có nhóm/tìm kiếm/thêm/sửa/trạng thái. | Màu xanh/kem giữ theo yêu cầu trước; nhóm xác nhận khác biệt so với mẫu xanh dương. |
| 2.3 Inventory | Ba tab, tìm kiếm, ba vùng thống kê, bảng có thumbnail fallback, giá vốn chưa có dữ liệu, tồn và badge; nút tạo phiếu và form nhiều dòng dùng API cũ. | Nguồn ảnh và quy tắc giá vốn/định giá tồn cần dữ liệu nghiệp vụ. |
| 2.4 Waiter | Ba mục dưới, sơ đồ và chi tiết riêng; giữ phiếu khi chuyển mục; gửi cố định có safe area/visual viewport và vùng chạm tối thiểu 44px. | Thử bàn phím ảo trên điện thoại thật ngoài kiểm tra viewport mô phỏng. |
| 2.5 KDS | Ba cột với số phiếu/dòng món, nhóm món thật, ghi chú, ảnh nếu có, mốc nhận, xuất kho trực tiếp qua StockPane cũ. | Bộ đếm/âm báo ở PR #8; phân khu và yêu cầu sửa/hủy riêng cần hợp đồng dữ liệu, không tự suy ra. |
| 2.6 POS | Hai cột, tìm bàn, tiền món tạm tính chưa giảm từ dòng món đã lưu; Thanh toán/Tra cứu; giữ báo giá/khóa request và kiểm tra lại API trước thanh toán. | Kiểm chứng khổ in và in lại ở #11. |
| 3.1–3.5 | Token màu/trạng thái/vùng chạm, Loading/Empty/Error, phản hồi đang xử lý và giữ dữ liệu khi lưu lỗi. | Nhóm xác nhận những sai khác được ghi trong bảng trên. |

### Token đang dùng

Giữ màu gốc theo yêu cầu của người phụ trách: nền `#f4f4ee`, bề mặt `#fffefa`, chữ/tiêu đề `#24372f`, chữ phụ `#56665c`, thương hiệu `#235d48`. Màu trạng thái bàn tập trung ở `--state-*-bg/text`, vùng chạm `--touch-size: 44px`, bo card `--card-radius: 12px`. Dashboard, Waiter, KDS và POS có bố cục riêng, dùng chung Field/Panel/Grid/Feedback/DataState thay vì ép về một kiểu trang.

Chưa coi #5 hoàn thành chỉ từ kết quả test/CI. Những điểm cần nhóm quyết định và phần mockup Figma trực tuyến vẫn được ghi mở; reviewer xác nhận trước khi chuyển `Refs #5` thành `Closes #5`.

## Bổ sung sau khi kiểm tra trên máy Windows của Trung

Trung đã chạy `check`, `build` và 45/45 test với Node.js 24.16.0, PostgreSQL 16.16 trên Windows sau khi áp dụng bản vá đồng bộ test. Script xác nhận còn 4 nhân viên public và không còn schema test. Đây là kết quả trước hai chỉnh sửa Dashboard cuối cùng; cần chạy lại script trên Windows sau khi áp dụng bản cuối.

Ảnh dưới đây do Trung gửi từ bản demo chạy trên Windows. Tên kích thước là viewport người dùng thiết lập; ảnh có thể có số pixel lớn hơn vì device pixel ratio. Một số ảnh được chụp khi trang đang cuộn, nên chỉ chứng minh phần nội dung đang hiện.

| Màn hình | Ảnh Windows | Nội dung quan sát được |
|---|---|---|
| Tổng quan | [Dashboard](screenshots/issue5/windows/manager-dashboard.webp) | Doanh thu 220.000đ, 1 hóa đơn, trung bình 220.000đ; 2 khách; 4 món bán mỗi món 1 phần. Ảnh trước lần sửa bộ lọc/ngày báo cáo cuối. |
| Thực đơn | [Thực đơn](screenshots/issue5/windows/manager-menu.webp) | Tìm kiếm, nhóm món, bốn thẻ món, thêm/sửa và trạng thái phục vụ. Ảnh món dùng chữ cái thay thế khi chưa có dữ liệu ảnh. |
| Kho | [Tồn kho](screenshots/issue5/windows/manager-inventory.webp) | Ba tab, tìm kiếm, thống kê, bảng nguyên liệu và cảnh báo. Ảnh trước lần nhập kho thử; người dùng xác nhận thử lọc nhóm và nhập kho đã đạt. |
| Thu ngân | [Hóa đơn đã thanh toán](screenshots/issue5/windows/cashier-paid.webp) | B01 thanh toán 4 món, tổng 220.000đ; tiền khách đưa 220.000đ, tiền thối 0đ; có nút in. |
| Phục vụ | [Giỏ món mobile](screenshots/issue5/windows/waiter-order.webp) | Ba món tổng 185.000đ, ghi chú không hành; nút Gửi bếp ở trên navigation ba mục, không bị navigation che trong ảnh. |
| KDS | [Ba cột KDS](screenshots/issue5/windows/kitchen-kds.webp) | B02 có Trà tắc chờ, Cơm gà đang chế biến kèm ghi chú, Bò lúc lắc hoàn thành. Hai dòng món chưa hoàn thành khớp dữ liệu trên ảnh. |

### Hai chỉnh sửa Dashboard cuối

- Dữ liệu `period` là ngày lịch: bảng và tooltip dùng `dd/mm/yyyy`, không hiển thị giờ phát sinh giả như `07:00` do chuyển múi giờ.
- Thu gọn vùng lọc báo cáo thành một hàng ở desktop khi đủ chỗ; ở kích thước nhỏ hơn tự xuống dòng. Giữ các trường ngày, nhóm kỳ và thao tác xem báo cáo.
- [Ảnh sau sửa 1440](screenshots/issue5/final/dashboard-1440.png), [1024](screenshots/issue5/final/dashboard-1024.png), [390](screenshots/issue5/final/dashboard-390.png) được chụp bằng Chromium với API thật và bộ dữ liệu PGlite riêng. Dữ liệu trong các ảnh này khác dữ liệu demo Windows của Trung; không có số liệu hardcode trong UI.
- Đã chạy lại `check`, `build` và 45/45 test trên PostgreSQL 16.16 ở Linux sau các chỉnh sửa cuối. Chromium kiểm tra viewport không tràn ngang, các trường lọc nằm trong màn hình và định dạng kỳ ngày/tuần/tháng. Cần xác nhận lại Windows và CI của commit được push.

Các khác biệt đã nêu về màu, dữ liệu giá vốn/ảnh, phân khu Bếp/Pha chế, yêu cầu sửa/hủy và phần phụ thuộc #8/#11 vẫn còn hiệu lực. Chưa có quyết định chấp nhận thay mặt reviewer.

## Xác nhận bản cuối trên Windows

- Node.js 24.16.0, PostgreSQL 16.16.
- Đã áp dụng bản sửa Dashboard cuối: ngày báo cáo và bộ lọc gọn.
- Check/build đạt; 45/45 test đạt, không bỏ qua test.
- Sau kiểm thử: giữ nguyên 4 nhân viên public, không còn schema test.
- Đã kiểm tra trực tiếp và lưu ảnh các màn hình theo vai trò.
- CI của commit mới và các sai khác Figma còn chờ reviewer xác nhận.
