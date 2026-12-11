# TÀI LIỆU KIỂM THỬ

**Môn học:** Nhập môn Công nghệ phần mềm  
**Đơn vị:** Bộ môn Công nghệ phần mềm – Khoa Công nghệ thông tin – Đại học Khoa học tự nhiên TP. HCM

*Yêu cầu nhóm sinh viên hoàn thành tài liệu kiểm thử cho đồ án đã được giao theo biểu mẫu đính kèm.*

---

Tài liệu tập trung vào các chủ đề:

- Tạo ra tài liệu kiểm thử phần mềm.  
- Hoàn chỉnh tài liệu kiểm thử phần mềm với các nội dung:  
  - Các test case  
- Đọc hiểu tài liệu kiểm thử phần mềm.

## 1. Bảng đánh giá thành viên

| MSSV | Họ Tên | % đóng góp (tối đa 100%) |
| :---- | :---- | :---- |
| 24120090 | Đặng Hồng Minh | 100% |
| 24120313 | Trần Kiến Hòa | 30% |
| 24120405 | Đinh Tiến Phát | 100% |
| 24120479 | Vũ Đức Trung | 100% |

## 2. Test case

### 2.1. Danh sách các test case

| STT | Tên test case | Đối tượng test | Ý nghĩa |
| :---- | :---- | :---- | :---- |
| 1 | Auth · đăng nhập chuẩn hóa username, chặn sai mật khẩu và tài khoản ngừng hoạt động | API `/auth/login` (`auth.ts`) | Đảm bảo chuẩn hóa tên đăng nhập, từ chối sai mật khẩu và tài khoản đã khóa (`401`/`403`). |
| 2 | Auth · giới hạn tốc độ đăng nhập sai tối đa 5 lần trong 5 phút | API `/auth/login` (`auth.ts`) | Chống dò mật khẩu bằng rate limit (`429` sau 5 lần sai liên tiếp). |
| 3 | Auth · kiểm tra phiên (`/auth/me`), đăng xuất thu hồi JWT và ngắt Socket.IO | API `/auth/me`, `/auth/logout`, Socket.IO | Xác minh token bị thu hồi sau đăng xuất và kết nối realtime bị ngắt ngay. |
| 4 | Auth · quản lý nhân viên: phân quyền, validate mật khẩu, chặn tự hạ quyền và thu hồi phiên | API `/employees` (`auth.ts`) | Bảo vệ phân quyền `MANAGER`, ràng buộc độ mạnh mật khẩu và thu hồi phiên khi khóa/đổi quyền. |
| 5 | Login UI · form, vai trò từ API và vòng đời phiên | UI `Login`, `App` (`login-ui.test.ts`) | Kiểm tra giữ dữ liệu form khi sai mật khẩu, điều hướng theo role từ API, giữ phiên khi reload và đăng xuất. |
| 6 | Catalog · quản lý nhóm món, món ăn, tìm kiếm và đồng bộ sự kiện | API `/menu-categories`, `/menu-items`, Socket.IO | Đảm bảo CRUD danh mục/món ăn, tìm kiếm, phân quyền và phát `MENU_UPDATED_EVENT`. |
| 7 | Catalog · tải lên, nén ảnh món ăn, phân quyền và giữ ảnh cũ khi lỗi | API `/menu-images`, `menu-upload.ts` | Kiểm tra phân quyền `MANAGER`, nén ảnh, adapter lưu trữ local/Supabase và giữ ảnh cũ khi upload lỗi. |
| 8 | Catalog · chỉ Bếp được báo hết món và phát `MENU_UPDATED_EVENT` | API `/menu-items/:id/report-unavailable` | Đảm bảo chỉ `CHEF` báo hết món và đồng bộ realtime tới Phục vụ, POS, KDS. |
| 9 | Catalog · xóa mềm nhóm món/món ăn, giữ hóa đơn cũ và xử lý đồng thời | API `/menu-categories`, `/menu-items` (`catalog-delete.test.ts`) | Đảm bảo xóa mềm không làm hỏng lịch sử hóa đơn và giữ tính toàn vẹn khi thao tác đồng thời. |
| 10 | Menu editor · hộp thoại tạo/sửa món, giữ lỗi, Escape và gỡ ảnh | UI `Menu` (`menu-dialog.test.ts`) | Kiểm tra modal thêm/sửa món, giữ nội dung form khi lưu lỗi và hủy/xác nhận gỡ ảnh. |
| 11 | Tables · tạo/sửa bàn và bảo vệ sức chứa theo lịch đặt hoặc lượt đang phục vụ | API `/tables` (`tables.test.ts`) | Ngăn giảm sức chứa bàn thấp hơn số khách đang phục vụ hoặc phiếu đặt sắp tới. |
| 12 | Tables · đặt bàn: chặn trùng giờ, cho phép giờ liền kề và đặt lại sau khi hủy | API `/reservations` (`tables.test.ts`) | Kiểm tra kiểm soát trùng lịch đặt bàn theo khoảng thời gian và tái sử dụng khung giờ sau khi hủy. |
| 13 | Tables · nhận khách theo phiếu đặt bàn và điều kiện dọn bàn sau thanh toán | API `/tables/:id/visits`, `/tables/:id/cleaned` | Xác nhận chuyển trạng thái bàn `AVAILABLE` → `OCCUPIED` → `CLEANING` → `AVAILABLE` đúng điều kiện. |
| 14 | Reservations & Date/time · chuẩn hóa ngày `dd/mm/yyyy`, múi giờ `Asia/Ho_Chi_Minh` và giữ dữ liệu cũ | `date-time.ts`, UI `Reservations` (`date-time.test.ts`) | Đảm bảo ngày giờ hoạt động độc lập múi giờ thiết bị, xử lý năm nhuận và bảo toàn booking cũ. |
| 15 | Orders · lưu nháp, gửi bếp chốt đơn giá, idempotency `request_id` và phát sự kiện | API `/visits/:id/orders`, `/orders/:id/send` | Xác nhận chốt `unit_price` tại thời điểm gọi món, chống trùng bằng `request_id` và phát `NEW_ORDER_EVENT`. |
| 16 | Orders · luồng trạng thái KDS, optimistic locking `version` và sửa/hủy món `QUEUED` | API `/order-items/:id` (`orders.test.ts`) | Kiểm tra sửa/hủy trực tiếp món `DRAFT`/`QUEUED`, khóa `COOKING`/`DONE`/`SERVED` và chặn ghi đè `version` cũ. |
| 17 | Orders · KDS giữ thứ tự FIFO theo `sent_at`, phân quyền và đồng bộ nhiều thiết bị | API `/kitchen/queue`, Socket.IO | Đảm bảo chỉ `CHEF` xem KDS, sắp xếp FIFO đúng thứ tự gửi bếp và đồng bộ đa thiết bị. |
| 18 | Unavailable dish · báo hết món tự hủy dòng `QUEUED`, giữ món đang làm/hóa đơn cũ và đồng bộ reconnect | API, Socket.IO (`unavailable-dish.test.ts`, `orders.test.ts`) | Đảm bảo rollback nguyên tử khi báo hết món, thông báo Phục vụ, chặn giỏ nháp và giữ lịch sử hóa đơn. |
| 19 | KDS UI · FIFO, bộ đếm chờ, âm báo tối đa 1 lần/đơn, lọc nhóm và trạng thái tải/lỗi | UI `Kitchen` (`kds-ui.test.ts`, `workspace-ui.test.ts`) | Kiểm tra hiển thị 3 cột KDS, cảnh báo quá hạn, lọc nhóm món và xử lý rỗng/lỗi/thử lại. |
| 20 | Checkout · xem trước hóa đơn, voucher, giảm giá và điều kiện món nháp | API `/visits/:id/invoice-preview`, `/vouchers` | Kiểm tra tính tạm tính, áp dụng mã giảm giá hợp lệ theo thời gian Việt Nam và loại món nháp/đã hủy. |
| 21 | Checkout · xác nhận thanh toán, kiểm tra `quote_key`, `confirm_pending`, idempotency và tính bất biến | API `/visits/:id/checkout` (`checkout.test.ts`) | Đảm bảo thanh toán nguyên tử, chống thanh toán lặp và khóa bất biến hóa đơn `PAID`. |
| 22 | POS UI · giữ trạng thái `uncertain`, `request_id`, khôi phục sau mất mạng/timeout và in hóa đơn | UI `Cashier` (`cashier-ui.test.ts`, `workspace-ui.test.ts`) | Kiểm tra tra cứu hóa đơn cũ, tính tiền thối, giữ `request_id` khi đứt kết nối/408 và in hóa đơn trình duyệt. |
| 23 | Inventory · danh mục nguyên liệu, cảnh báo tồn thấp, khóa đơn vị tính và ảnh nguyên liệu | API `/ingredients`, `/ingredient-images` (`inventory.test.ts`) | Xác nhận CRUD nguyên liệu, cảnh báo `low_stock`, khóa đổi đơn vị khi đã phát sinh phiếu và upload/dọn ảnh thừa. |
| 24 | Inventory · nhập kho, xuất kho nguyên tử, tìm kiếm `?q=` và idempotency | API `/stock-receipts`, `/stock-issues` (`inventory.test.ts`) | Kiểm tra cộng/trừ tồn kho trong transaction, rollback khi 1 dòng vượt tồn, lọc lịch sử `?q=` và chống trùng `request_id`. |
| 25 | Inventory UI · tải/thay/gỡ ảnh nguyên liệu, khóa nút khi đang upload và giữ form khi lỗi | UI `Inventory` (`inventory-ui.test.ts`) | Kiểm tra Quản lý tải/thay/gỡ ảnh, Bếp hiển thị ảnh và chống gắn nhầm ảnh khi đổi dòng trong lúc upload chậm. |
| 26 | Reports · phân quyền, validate kỳ báo cáo, múi giờ `Asia/Ho_Chi_Minh` và khung giờ cao điểm | API `/reports/revenue`, `/reports/peak-hours` (`reports.test.ts`) | Đảm bảo chỉ `MANAGER` xem báo cáo, giới hạn tối đa 365 ngày, tính doanh thu theo `PAID` và thống kê 24 giờ. |
| 27 | Reports · xuất báo cáo Excel (`.xlsx`), PDF và đồng bộ UI biểu đồ/bộ lọc | API `/reports/export`, UI `Reports` (`reports.test.ts`) | Kiểm tra xuất file `.xlsx`/`.pdf` tiếng Việt có dấu, kỳ rỗng và đồng bộ bộ lọc ngày `dd/mm/yyyy`. |
| 28 | Workspace UI · điều hướng tác vụ, giữ form khi lỗi, sửa/hủy món chờ và kho | UI Quản lý, Phục vụ, Bếp, Thu ngân (`workspace-ui.test.ts`, `review-ui.test.ts`) | Kiểm tra toàn bộ tương tác giao diện theo vai trò, bố cục di động, phản hồi mạng lỗi và fallback ảnh món ăn. |
| 29 | RestoHub E2E · đặt bàn, gọi món, KDS, hóa đơn, kho và phân quyền | Toàn bộ luồng API + DB + Socket.IO (`workflow.test.ts`) | Kiểm tra luồng vận hành khép kín từ đặt bàn → gọi món → bếp chế biến → phục vụ → thanh toán → dọn bàn. |
| 30 | Inventory controls · đơn vị tính, xóa mềm, tái sử dụng mã và bảo toàn lịch sử | API `/ingredients`, `/stock-receipts`, `/stock-issues` (`inventory-controls.test.ts`) | Kiểm tra sáu đơn vị hợp lệ, giữ đơn vị cũ, mã chỉ trùng khi đã xóa mềm, chặn dòng kho đã xóa và giữ lịch sử. |
| 31 | Stock counts · phiếu kiểm kê nháp, xác nhận, phân quyền và chống điều chỉnh lặp | API `/stock-counts`, `/stock-counts/:id/confirm` (`stock-counts.test.ts`) | Kiểm tra Bếp lập nháp, Quản lý xác nhận; bảo toàn lịch sử và rollback nếu tồn/phiên bản thay đổi. |
| 32 | Stock counts UI · lập/sửa nháp, kiểm đếm lại và hướng dẫn trước xác nhận | UI `StockCounts` (`stock-counts-ui.test.ts`) | Kiểm tra bỏ qua dòng trống, giữ form khi lỗi, ẩn dòng đã xóa không còn số đếm và chặn xác nhận thiếu lý do chênh lệch. |
| 33 | Notifications UI · tự đóng thông báo tạm sau 5 giây | UI thông báo dùng chung và Socket.IO (`notifications-ui.test.ts`) | Kiểm tra thời gian hiển thị độc lập, thông báo cùng nội dung, hàng đợi, đóng thủ công và giữ các lỗi/cảnh báo còn hiệu lực. |

### 2.2. Đặc tả các test case

#### 2.2.1. Xóa mềm nhóm món/món ăn, bảo toàn hóa đơn cũ và xử lý đồng thời

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Xóa mềm nhóm món/món ăn, bảo toàn hóa đơn cũ và xử lý đồng thời |
| **Related Use case** | UC02 — Quản lý thực đơn; liên quan UC04–UC06 khi món đã được gọi hoặc thanh toán. |
| **Context** | Có phiên Quản lý, Phục vụ, Bếp và Thu ngân; fixture `seedRestaurant()` tạo thực đơn, phiếu đã gửi, giỏ nháp và một hóa đơn PAID. Quản lý tạo nhóm thử nghiệm; lưu bản chụp dữ liệu hóa đơn/báo cáo trước khi xóa. |
| **Input Data** | Nhóm “Nhóm thử xóa”, đổi thành “Nhóm mới”; món Cơm gà xối mỡ được chuyển vào nhóm này. Món Nước cam đã có trên hóa đơn cũ. Tên nhóm rỗng, dài 81 ký tự và trùng tên nhóm có sẵn là các dữ liệu không hợp lệ. ID lấy từ response, không gán cố định. |
| **Expected Output** | 1. Vai trò khác MANAGER bị từ chối sửa/xóa nhóm và xóa món (`403`); tên rỗng/quá dài trả `400`, tên trùng trả `409`.<br>2. Đổi tên nhóm thành công (`200`), món thuộc nhóm hiển thị tên mới; không xóa được nhóm còn món (`409`).<br>3. Xóa mềm món trả `204`, đặt `deleted_at`, ngừng phục vụ và loại khỏi danh sách mặc định. DELETE lặp vẫn `204`, không đổi mốc xóa đầu tiên.<br>4. Không gọi mới hoặc gửi nháp chứa món đã xóa (`409`). Dòng đã gửi Bếp tiếp tục được xử lý; nhóm không còn món hoạt động có thể xóa.<br>5. Hóa đơn/báo cáo trước và sau xóa giống nhau. Cạnh tranh tạo/chuyển món và xóa nhóm không để lại món hoạt động thuộc nhóm đã xóa; cập nhật được phát qua Socket.IO. |
| **Test steps** | 1. Khởi tạo fixture; lấy hóa đơn cũ và báo cáo làm dữ liệu đối chiếu.<br>2. Dùng Phục vụ/Bếp/Thu ngân thử sửa/xóa, sau đó dùng Quản lý thử các tên nhóm không hợp lệ.<br>3. Đổi tên nhóm; chuyển món vào nhóm; đọc lại thực đơn và thử xóa nhóm khi còn món.<br>4. Tạo phiếu nháp có món cần xóa. Quản lý xóa món, gửi lại DELETE và đọc lại thực đơn.<br>5. Thử gọi mới/gửi nháp món đã xóa; bỏ dòng không hợp lệ rồi gửi phần còn lại.<br>6. Cho Bếp bắt đầu một dòng đã gửi trước khi xóa; xóa nhóm đã trống và thử tạo/chuyển món vào nhóm đã xóa.<br>7. Xóa món đã có hóa đơn rồi so sánh dữ liệu hóa đơn/báo cáo với bản chụp ban đầu.<br>8. Chạy các request tạo/chuyển/xóa cạnh tranh và truy vấn kiểm tra quan hệ nhóm–món còn hợp lệ. |
| **Actual Output** | Ba kiểm thử liên quan đều Passed: quyền/tên nhóm được chặn đúng mã lỗi; nhóm còn món không xóa được; món đã xóa không còn trong menu, phiếu nháp bị chặn và DELETE lặp giữ mốc xóa. Hóa đơn/báo cáo cũ được assert bằng deepEqual, số hóa đơn vẫn là 1. Các tình huống cạnh tranh không sinh món hoạt động thuộc nhóm đã xóa. Căn cứ kiểm thử: [tests/catalog-delete.test.ts:11](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/catalog-delete.test.ts#L11); [tests/catalog-delete.test.ts:70](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/catalog-delete.test.ts#L70); [tests/catalog-delete.test.ts:97](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/catalog-delete.test.ts#L97). |
| **Result** | **Passed** |

#### 2.2.2. Đặt bàn: chặn trùng giờ, cho phép giờ liền kề và đặt lại sau khi hủy

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Đặt bàn: chặn trùng giờ, cho phép giờ liền kề và đặt lại sau khi hủy |
| **Related Use case** | UC03 — Quản lý bàn và đặt bàn. |
| **Context** | Bàn B02 sức chứa 4 đang trống; có phiên Quản lý, Phục vụ và Thu ngân. Dùng `nearReservationWindow()` để tạo khoảng thời gian sắp tới, cùng ngày Việt Nam, tránh dữ liệu ngày cố định đã quá hạn. |
| **Input Data** | Khoảng A = [T0,T1), khoảng B = [T_overlap,T2) với T0 < T_overlap < T1, khoảng C = [T1,T2). Lịch hợp lệ có 2 khách; ca quá sức chứa có 6 khách; ca quá khứ bắt đầu trước hiện tại 1 phút. Tên khách/số điện thoại chỉ là dữ liệu giả lập. |
| **Expected Output** | 1. Thu ngân không được đọc danh sách đặt bàn (`403`). Quá sức chứa trả `409`; thời điểm bắt đầu trong quá khứ trả `400`.<br>2. Tạo A thành công (`201`). Khi sắp đến giờ, bàn có `status=AVAILABLE` nhưng `display_status=RESERVED`; đây là trạng thái hiển thị giữ chỗ.<br>3. B giao nhau với A bị từ chối (`409`); C bắt đầu đúng thời điểm A kết thúc được chấp nhận (`201`), theo quy ước khoảng nửa kín [bắt đầu, kết thúc).<br>4. Sửa A hợp lệ trả `200`; hủy A trả `200`. Không tiếp tục sửa/hủy lại phiếu đã hủy (`409`). Tạo lại đúng khoảng A sau khi hủy thành công (`201`). |
| **Test steps** | 1. Tạo B02 sức chứa 4; tính T0, T1, T_overlap và T2 từ helper của bộ test.<br>2. Thử quyền Thu ngân, lịch 6 khách và lịch bắt đầu trong quá khứ.<br>3. Phục vụ tạo lịch A cho 2 khách và đọc danh sách bàn để kiểm tra trạng thái giữ chỗ.<br>4. Tạo B trùng một phần với A; kiểm tra bị chặn và A vẫn còn nguyên.<br>5. Tạo C bắt đầu tại T1; kiểm tra được chấp nhận.<br>6. Sửa A thành 3 khách; hủy A; thử hủy lại phiếu đó.<br>7. Tạo một lịch mới trong khoảng [T0,T1) vừa được giải phóng. |
| **Actual Output** | Kiểm thử đặt bàn Passed: nhận đúng 403/409/400 cho quyền, sức chứa và quá khứ; lịch đầu trả 201; status vật lý AVAILABLE và display_status RESERVED. Khoảng giao nhau nhận 409, khoảng liền kề nhận 201. Sửa/hủy trả 200, hủy lại 409; đặt lại khung giờ đã hủy trả 201. Căn cứ kiểm thử: [tests/tables.test.ts:41](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/tables.test.ts#L41); [tests/reservation-fixtures.ts:1](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/reservation-fixtures.ts#L1). |
| **Result** | **Passed** |


#### 2.2.3. Nhận khách theo phiếu đặt bàn và dọn bàn sau thanh toán

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Nhận khách theo phiếu đặt bàn và dọn bàn sau thanh toán |
| **Related Use case** | UC03 — Quản lý bàn và đặt bàn; liên quan UC04–UC06 trong luồng phục vụ và thanh toán. |
| **Context** | Bàn sức chứa 4 có lịch đặt gần hiện tại, 2 khách. Đã chuẩn bị các phiên đúng vai trò. Hai nhánh kiểm tra độc lập: nhánh bảo vệ trạng thái dọn bàn trong `tables.test.ts` và luồng thanh toán thật qua API trong `workflow.test.ts`. |
| **Input Data** | Nhận khách với `guest_count=2`, `reservation_id` hợp lệ; thử thiếu `reservation_id` và thử 5 khách. Luồng E2E dùng B01, 2 phần Cơm gà giá 65.000 đ, 1 phần Trà giá 25.000 đ rồi hủy Trà; voucher SALE10, thanh toán CASH 120.000 đ. |
| **Expected Output** | 1. Bàn đang giữ chỗ yêu cầu đúng `reservation_id`; thiếu thông tin trả `409`, vượt sức chứa trả `400`. Nhận khách hợp lệ trả `201` và có ID lượt phục vụ.<br>2. Không xếp thêm lượt mới khi bàn đang phục vụ (`409`); không xác nhận dọn ngay khi chưa đủ điều kiện (`409`).<br>3. Ở luồng E2E, sau khi các dòng hợp lệ được phục vụ và thanh toán thành công, bàn chuyển `CLEANING`.<br>4. Xác nhận dọn trả `204`; đọc lại bàn có `status=AVAILABLE`.<br>5. Nhánh phòng vệ bổ sung: khi cố định trạng thái CLEANING bằng fixture DB nhưng còn dòng QUEUED, dọn bàn bị chặn; sau khi dòng đó CANCELLED, dọn được. |
| **Test steps** | 1. Tạo bàn và lịch đặt sắp tới cho 2 khách.<br>2. Thử nhận khách không truyền reservation_id và nhận quá 4 khách; sau đó nhận đúng lịch đặt.<br>3. Thử mở thêm lượt khách và thử xác nhận dọn bàn ngay khi đang phục vụ.<br>4. Ở luồng E2E, gửi 2 phần Cơm gà và 1 phần Trà; hủy Trà, Bếp start/done Cơm gà, Phục vụ xác nhận served.<br>5. Thu ngân xem trước, áp SALE10 và xác nhận thanh toán theo báo giá hiện hành; đối chiếu tổng 117.000 đ.<br>6. Đọc trạng thái CLEANING; Phục vụ gọi cleaned và kiểm tra bàn về AVAILABLE.<br>7. Chạy nhánh bảo vệ riêng trong tables.test.ts: fixture đặt bàn thành CLEANING khi còn QUEUED, thử dọn bị chặn; hủy dòng rồi dọn lại. |
| **Actual Output** | Cả test điều kiện bàn và E2E đều Passed. Nhận thiếu lịch giữ chỗ trả 409, quá sức chứa trả 400, nhận hợp lệ trả 201. Dọn khi còn QUEUED bị chặn 409. Luồng E2E thanh toán tổng 117000, bàn CLEANING; cleaned trả 204 và trạng thái cuối AVAILABLE. Nhánh phòng vệ dùng fixture DB riêng để mô phỏng CLEANING, không giả nhận là một thanh toán thật. Căn cứ kiểm thử: [tests/tables.test.ts:127](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/tables.test.ts#L127); [tests/workflow.test.ts:7](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/workflow.test.ts#L7). |
| **Result** | **Passed** |

#### 2.2.4. Lưu nháp, gửi Bếp, giữ đơn giá và chống tạo phiếu trùng

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Lưu nháp, gửi Bếp, giữ đơn giá và chống tạo phiếu trùng |
| **Related Use case** | UC04 — Gọi món; UC05 — Xử lý món tại Bếp. |
| **Context** | Có lượt phục vụ B01, 2 khách; món Phở bò giá 60.000 đ, Trà đá 10.000 đ. Phục vụ có quyền tạo phiếu; kết nối Socket.IO của Bếp được thiết lập trước khi gửi. |
| **Input Data** | UUID R1; body nháp `send=false`, 2 phần Phở bò, ghi chú “Không hành”. Sửa thành 3 phần, ghi chú “Thêm chanh”. Sau khi gửi, Quản lý đổi giá thực đơn thành 85.000 đ. |
| **Expected Output** | 1. Quản lý tạo phiếu thay Phục vụ bị từ chối (`403`). Tạo nháp trả `201`, `sent_at=null`, chưa xuất hiện trong KDS.<br>2. Gửi lại đúng R1 và đúng payload trả `200`, cùng ID phiếu; đổi payload nhưng giữ R1 trả `409`.<br>3. Sửa nháp hợp lệ trả `200`. Gửi Bếp trả `200`, có sent_at, phát NEW_ORDER_EVENT cho Bếp với ID đúng; gửi lại endpoint send không sinh phiếu trùng.<br>4. Sau khi giá thực đơn đổi thành 85.000 đ, dòng trong KDS vẫn có `unit_price=60000`.<br>5. Món đã báo hết không thể được thêm vào phiếu mới (`409`). |
| **Test steps** | 1. Tạo phiên, thực đơn, bàn và lượt phục vụ; kết nối Socket.IO của Bếp.<br>2. Thử tạo phiếu bằng vai trò Quản lý, rồi Phục vụ tạo nháp với R1.<br>3. Kiểm tra sent_at và KDS; gửi lại cùng request, sau đó thử đổi send nhưng giữ R1.<br>4. Sửa số lượng/ghi chú dòng nháp với version hiện hành.<br>5. Gửi phiếu; chờ NEW_ORDER_EVENT và kiểm tra ID; gửi lại endpoint send.<br>6. Đổi giá Phở bò trong thực đơn, đọc KDS và đối chiếu đơn giá đã lưu.<br>7. Tạo một dòng Trà đá đang chờ, Bếp báo hết với đúng order_item_id/version, thử gọi mới món đó. |
| **Actual Output** | Kiểm thử Passed: nháp có sent_at=null, KDS rỗng; retry cùng UUID trả cùng ID, đổi payload trả 409. Sửa nháp thành 3 phần thành công; gửi Bếp nhận NEW_ORDER_EVENT đúng ID và gửi lại không tạo phiếu mới. Sau đổi giá thực đơn lên 85000, đơn giá dòng đã gửi vẫn 60000. Gọi mới món hết bị chặn 409. Căn cứ kiểm thử: [tests/orders.test.ts:32](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L32). |
| **Result** | **Passed** |

#### 2.2.5. Luồng trạng thái KDS, kiểm tra version và sửa/hủy món đang chờ

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Luồng trạng thái KDS, kiểm tra version và sửa/hủy món đang chờ |
| **Related Use case** | UC04 — Gọi món; UC05 — Xử lý món tại Bếp. |
| **Context** | Phục vụ đã gửi phiếu có 2 dòng cùng món Phở bò, số lượng lần lượt 2 và 1. Mỗi response cung cấp version mới; dùng version mới đó cho bước kế tiếp. |
| **Input Data** | Dòng A: `edit quantity=3, note="Ít đá"`, rồi giảm còn 1; start → done → served. Dòng B: cancel khi QUEUED. Các biến thể gồm request edit không có dữ liệu, version cũ, hành động sai vai trò và sửa/hủy ở COOKING/DONE/SERVED. |
| **Expected Output** | 1. Edit thiếu quantity và note trả `400`. Phục vụ sửa QUEUED trực tiếp, không cần kitchen_approved; số lượng/ghi chú thay đổi, đơn giá giữ nguyên, version tăng.<br>2. Version cũ trả `409`; Phục vụ không được start, Bếp không được edit/served (`403`); chuyển QUEUED thẳng sang DONE bị chặn (`409`).<br>3. Chuyển QUEUED → COOKING → DONE → SERVED theo đúng vai trò thành công (`200`).<br>4. COOKING/DONE không thể sửa hoặc hủy, kể cả dùng version hiện hành (`409`); SERVED không thể hủy (`409`).<br>5. Dòng B đang QUEUED được hủy (`200`), chuyển CANCELLED và biến mất khỏi KDS; không thể sửa lại dòng đã hủy. |
| **Test steps** | 1. Tạo phiếu gửi Bếp có 2 dòng và lưu ID/version của từng dòng.<br>2. Thử edit rỗng, rồi Phục vụ tăng A lên 3, thêm ghi chú và giảm về 1.<br>3. Dùng version ban đầu để start; thử các thao tác start/edit bằng vai trò không có quyền.<br>4. Thử done trước start; sau đó Bếp start đúng version.<br>5. Thử edit/cancel A khi COOKING bằng cả version cũ và mới.<br>6. Bếp done; thử edit/cancel khi DONE. Phục vụ served; thử cancel khi SERVED.<br>7. Phục vụ cancel B khi còn QUEUED; thử sửa lại và đọc KDS để xác nhận dòng B không còn. |
| **Actual Output** | Kiểm thử Passed: edit rỗng 400; sửa QUEUED tăng/giảm lượng thành công, giữ đơn giá và tăng version. Version cũ/tiến độ sai trả 409, vai trò sai trả 403. Dòng A đi đúng COOKING → DONE → SERVED, các lần sửa/hủy bị cấm nhận 409. Dòng B cancel thành CANCELLED và không còn trong KDS. Căn cứ kiểm thử: [tests/orders.test.ts:107](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L107). |
| **Result** | **Passed** |

#### 2.2.6. Báo hết món: hủy dòng chờ, bảo toàn món đang làm và đồng bộ các màn hình

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Báo hết món: hủy dòng chờ, bảo toàn món đang làm và đồng bộ các màn hình |
| **Related Use case** | UC02 — Quản lý thực đơn; UC04–UC05 — Gọi và xử lý món; liên quan UC06 khi báo giá thay đổi. |
| **Context** | Cùng món Phở bò có 2 dòng QUEUED ở hai lượt mở, các dòng khác ở COOKING/DONE/SERVED và một hóa đơn PAID. Có phiếu nháp chứa món đó. Bếp, Phục vụ và Thu ngân có kết nối realtime. Các kiểm tra UI dùng fixture seedRestaurant() với Cơm gà xối mỡ/Trà tắc/Nước cam. |
| **Input Data** | Báo hết phải gửi `order_item_id` và `version` của một dòng QUEUED đúng món. Thử body rỗng/thiếu trường, vai trò không phải CHEF, ngữ cảnh dòng đã COOKING, version cũ và cạnh tranh start/report. Giỏ có thêm món khác còn phục vụ. |
| **Expected Output** | 1. Chỉ CHEF được báo hết (`403` với vai trò bị cấm); thiếu ngữ cảnh trả `400`; dòng đã đổi trạng thái/version cũ trả `409`, không làm món ngừng phục vụ hoặc hủy dòng khác.<br>2. Báo hết hợp lệ trả `200`, is_available=false; đúng 2 dòng QUEUED mục tiêu chuyển CANCELLED, lý do “Món đã hết” và gỡ khỏi KDS. Các dòng đang chế biến/hoàn thành/đã phục vụ và hóa đơn cũ giữ nguyên.<br>3. Chặn gọi mới và gửi nháp chứa món hết (`409`). Giỏ UI giữ các dòng để người dùng bỏ món không hợp lệ; nút gửi bị khóa đến khi xử lý xong.<br>4. Phục vụ nhận tên món và thông tin hủy qua sự kiện; reconnect đọc lại đúng trạng thái. POS buộc xem lại báo giá nếu nội dung đã thay đổi.<br>5. Nút Báo hết món chỉ hiện ở QUEUED, ẩn ở COOKING/DONE. Thông báo tạm của Phục vụ tự đóng sau 5 giây; các cảnh báo nghiệp vụ còn hiệu lực được giữ.<br>6. Lỗi trong giao dịch gây rollback; cạnh tranh start/report chỉ một thao tác thắng, thao tác còn lại nhận 409; tạo/gửi món đồng thời không gây deadlock. |
| **Test steps** | 1. Tạo các lượt/dòng ở những trạng thái nêu trên, lưu hóa đơn cũ và kết nối Socket.IO.<br>2. Thử quyền sai, body thiếu trường và báo hết từ dòng đã start; kiểm tra menu/dòng khác không bị thay đổi.<br>3. Báo hết từ một dòng QUEUED đúng ngữ cảnh; đối chiếu cancelled_item_ids và các sự kiện phát ra.<br>4. Đọc KDS và lịch sử lượt; kiểm tra chỉ dòng QUEUED của đúng món bị hủy. Thử gọi mới và gửi phiếu nháp cũ.<br>5. Ở UI Phục vụ, kiểm tra nút gọi món, giỏ nháp và bỏ món hết để gửi phần còn lại. Ngắt/kết nối lại để kiểm tra dữ liệu được tải lại.<br>6. Ở KDS, kiểm tra nút báo hết chỉ hiện khi QUEUED; start/done và kiểm tra nút biến mất.<br>7. Ở POS, báo hết món thuộc báo giá đang xem; kiểm tra báo giá cũ bị hủy và tạm tính được cập nhật.<br>8. Chạy nhánh rollback, cạnh tranh và kiểm tra timer 5 giây bằng đồng hồ giả lập trong notifications-ui.test.ts. |
| **Actual Output** | Chín kiểm thử liên quan đều Passed. API báo hết hợp lệ trả false cho is_available và hủy đúng 2 ID dòng chờ; các trạng thái COOKING/DONE/SERVED cùng hóa đơn PAID giữ nguyên. Thiếu ngữ cảnh trả 400, dòng cũ/đã nấu trả 409; các nhánh rollback/cạnh tranh không làm dữ liệu sai. UI Phục vụ giữ giỏ nhưng khóa gửi cho tới khi bỏ món hết; KDS chỉ có nút ở QUEUED; POS hủy báo giá cũ khi cần. Thời hạn thông báo được kiểm chứng bằng timer giả lập JSDOM, không ghi nhận là đo trên trình duyệt thật. Căn cứ kiểm thử: [tests/catalog.test.ts:79](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/catalog.test.ts#L79); [tests/orders.test.ts:286](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L286); [tests/orders.test.ts:466](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L466); [tests/orders.test.ts:575](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L575); [tests/orders.test.ts:655](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/orders.test.ts#L655); [tests/unavailable-dish.test.ts:7](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/unavailable-dish.test.ts#L7); [tests/unavailable-dish.test.ts:118](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/unavailable-dish.test.ts#L118); [tests/unavailable-dish.test.ts:206](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/unavailable-dish.test.ts#L206); [tests/notifications-ui.test.ts:136](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/notifications-ui.test.ts#L136). |
| **Result** | **Passed** |

#### 2.2.7. Xem trước hóa đơn: voucher, giảm giá và phiếu nháp

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Xem trước hóa đơn: voucher, giảm giá và phiếu nháp |
| **Related Use case** | UC06 — Thanh toán và lập hóa đơn. |
| **Context** | Lượt B01 có 2 phần Bún chả giá 50.000 đ/phần. Quản lý tạo voucher, Thu ngân xem trước thanh toán. Thời hạn voucher được tạo tương đối so với hiện tại; không dùng ngày hết hạn cố định. |
| **Input Data** | FIXED20: giảm 20.000 đ, tối thiểu 80.000 đ, hiệu lực từ hiện tại−1 giờ đến hiện tại+1 giờ. HIGHMIN: 20%, tối thiểu 500.000 đ. EXPIRED: đã hết hạn. Thử voucher cùng discount_amount=5000 và giảm trực tiếp 200.000 đ. |
| **Expected Output** | 1. Lượt chưa có món hoặc còn phiếu DRAFT không được xem trước (`409`); Phục vụ xem trước bị cấm (`403`). Thu ngân không được tạo voucher (`403`).<br>2. Sau gửi Bếp, FIXED20 hợp lệ: subtotal=100000, discount_amount=20000, total_amount=80000, pending=true vì món còn chờ.<br>3. Không dùng đồng thời voucher và giảm trực tiếp; không giảm quá tạm tính; mã hết hạn/chưa đủ tối thiểu đều bị từ chối (`400`).<br>4. Báo giá chỉ là dữ liệu xem trước; việc xác nhận thanh toán là bước riêng ở mục 2.2.8. |
| **Test steps** | 1. Tạo lượt phục vụ chưa có món; Thu ngân và Phục vụ thử xem trước.<br>2. Tạo nháp 2 phần Bún chả; thử xem trước khi chưa gửi rồi gửi Bếp.<br>3. Thử tạo voucher bằng Thu ngân; Quản lý tạo FIXED20, HIGHMIN và EXPIRED.<br>4. Thu ngân lần lượt xem trước với hai kiểu giảm đồng thời, giảm vượt tiền hàng, HIGHMIN và EXPIRED.<br>5. Xem trước với mã “fixed20”; đối chiếu ba số tiền và cờ pending. |
| **Actual Output** | Kiểm thử Passed: lượt rỗng/còn nháp nhận 409, quyền sai nhận 403; các kiểu giảm không hợp lệ nhận 400. Mã fixed20 được chấp nhận sau khi gửi Bếp; quote có subtotal=100000, discount_amount=20000, total_amount=80000 và pending=true. Căn cứ kiểm thử: [tests/checkout.test.ts:26](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/checkout.test.ts#L26). |
| **Result** | **Passed** |

#### 2.2.8. Xác nhận thanh toán: báo giá hiện hành, chống lặp và hóa đơn bất biến

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Xác nhận thanh toán: báo giá hiện hành, chống lặp và hóa đơn bất biến |
| **Related Use case** | UC06 — Thanh toán và lập hóa đơn; liên quan UC03 khi bàn chuyển chờ dọn. |
| **Context** | B01 có 2 phần Bún chả, tạm tính 100.000 đ. Ban đầu món QUEUED, sau đó Bếp hoàn thành làm thay đổi điều kiện báo giá. Mỗi lần retry cùng giao dịch phải giữ nguyên UUID và payload. |
| **Input Data** | Báo giá ban đầu Q0; thử QR thiếu confirm_pending, QR có cash_received, CASH đưa 50.000 đ. Sau DONE lấy Q1 với discount_amount=10000; xác nhận CASH, cash_received=150000, request_id=R_pay. Thử lặp đúng payload, thay cash_received và đổi request_id. |
| **Expected Output** | 1. Còn món chờ mà không xác nhận confirm_pending trả `409`; tổ hợp phương thức/tiền không hợp lệ hoặc tiền đưa thiếu trả `400`.<br>2. Q0 không còn dùng được khi trạng thái món thay đổi (`409`); báo giá mới pending=false.<br>3. Thanh toán Q1 thành công (`201`), giảm 10.000 đ, tổng 90.000 đ, hóa đơn PAID và bàn CLEANING.<br>4. Gửi lại đúng R_pay/payload trả `200`, cùng ID hóa đơn. Giữ UUID nhưng đổi tiền hoặc dùng UUID khác sau khi đã thanh toán trả `409`.<br>5. Chỉ có một hóa đơn PAID cho visit_id. Cập nhật/xóa dữ liệu hóa đơn bị DB từ chối; tra cứu lặp cùng hóa đơn giữ nguyên dữ liệu; Phục vụ không được truy cập danh sách hóa đơn (`403`). |
| **Test steps** | 1. Gửi 2 phần Bún chả; Thu ngân lấy Q0 khi món còn chờ.<br>2. Thử ba request thiếu confirm_pending, sai CASH/QR và tiền đưa thiếu.<br>3. Bếp start/done; thử thanh toán bằng Q0 và kiểm tra bị từ chối.<br>4. Lấy Q1 với giảm trực tiếp 10.000 đ; xác nhận CASH đưa 150.000 đ bằng R_pay.<br>5. Gửi lại nguyên request; tiếp tục thử thay tiền khách đưa và đổi request_id.<br>6. Truy vấn invoices theo visit_id; đọc trạng thái bàn. Thử UPDATE invoices và DELETE invoice_items trong CSDL kiểm thử.<br>7. Tìm hóa đơn bằng mã thường, đọc chi tiết cùng hóa đơn hai lần và đối chiếu dữ liệu với response thanh toán. |
| **Actual Output** | Kiểm thử Passed: các nhánh confirm_pending/báo giá cũ nhận 409, phương thức và tiền không hợp lệ nhận 400. Thanh toán hợp lệ trả 201, total_amount=90000, discount_amount=10000. Retry trả 200 và cùng ID; đổi dữ liệu/UUID bị chặn 409. DB chỉ có một hóa đơn PAID, thao tác sửa/xóa bị từ chối; bàn CLEANING; các lần tra cứu chi tiết bằng deepEqual giữ nguyên hóa đơn. Căn cứ kiểm thử: [tests/checkout.test.ts:89](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/checkout.test.ts#L89). |
| **Result** | **Passed** |

#### 2.2.9. Nhập/xuất kho nguyên tử, tìm kiếm lịch sử và chống gửi phiếu trùng

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Nhập/xuất kho nguyên tử, tìm kiếm lịch sử và chống gửi phiếu trùng |
| **Related Use case** | UC07 — Quản lý kho nguyên liệu. |
| **Context** | Có Bột mì NL01 và Đường NL02, đơn vị kg, tồn ban đầu 0; Quản lý được nhập, Bếp được xuất. Fixture gốc còn gửi unit_cost để kiểm tra tương thích API; giao diện mới không yêu cầu nhập đơn giá. |
| **Input Data** | Nhập 5.500 kg Bột mì và 2.000 kg Đường, nhà cung cấp “Công ty Thực phẩm”. Phiếu xuất sai: 2.000 kg Bột mì và 3.000 kg Đường. Phiếu xuất đúng: 2.250 kg Bột mì và 1.500 kg Đường. Mỗi phiếu có UUID riêng; retry giữ UUID và người gửi. |
| **Expected Output** | 1. Bếp nhập kho bị từ chối (`403`); một nguyên liệu lặp hai dòng trên phiếu trả `400`.<br>2. Nhập hợp lệ trả `201`; retry trả `200` cùng ID, tồn không cộng lần hai; đổi payload giữ UUID trả `409`.<br>3. Xuất sai trả `409`; tồn vẫn 5.500 và 2.000, không có phiếu xuất được lưu dù dòng đầu đủ tồn.<br>4. Xuất đúng trả `201`; retry trả `200` cùng ID, tồn cuối là 3.250 và 0.500. Người gửi khác dùng lại UUID bị từ chối (`409`).<br>5. Tìm lịch sử bằng mã phiếu/tên nguyên liệu/lý do qua ?q= trả đúng kết quả, có tên người lập. Ký tự % được xử lý là từ khóa literal; không trả toàn bộ lịch sử.<br>6. Số lượng dự kiến dùng milliunit chính xác: 0.100+0.2=0.300; 10000000000.123−0.124=9999999999.999; số âm được nhận biết, quantity=0 không hợp lệ. |
| **Test steps** | 1. Tạo hai nguyên liệu; thử nhập bằng Bếp và nhập lặp nguyên liệu trên cùng phiếu.<br>2. Quản lý nhập số lượng hợp lệ, gửi lại nguyên phiếu, rồi thử đổi nhà cung cấp nhưng giữ UUID.<br>3. Bếp gửi phiếu xuất có dòng Đường vượt tồn; đọc lại tồn và lịch sử phiếu xuất.<br>4. Gửi phiếu xuất đúng; gửi lại cùng UUID; thử dùng người gửi khác với UUID đó.<br>5. Đọc tồn cuối và lịch sử có người lập. Tìm phiếu theo mã, “Bột mì”, lý do xuất, từ khóa không tồn tại và ký tự %.<br>6. Chạy các assertion của adjustStock để đối chiếu phép cộng/trừ chính xác theo ba chữ số thập phân. |
| **Actual Output** | Kiểm thử Passed: nhập mới 201, retry 200 cùng ID; dữ liệu trùng/người gửi sai bị chặn. Phiếu xuất vượt tồn nhận 409, tồn vẫn 5.500/2.000 và lịch sử xuất rỗng. Xuất đúng rồi retry chỉ trừ một lần, tồn cuối 3.250/0.500. Bộ lọc mã/tên/lý do trả đúng kết quả và % không mở rộng thành wildcard. Các phép milliunit khớp 0.300, 9999999999.999 và -0.001. Căn cứ kiểm thử: [tests/inventory.test.ts:53](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/inventory.test.ts#L53). |
| **Result** | **Passed** |

#### 2.2.10. Báo cáo: phân quyền, kỳ thời gian Việt Nam và khung giờ cao điểm

| Trường | Nội dung |
| :--- | :--- |
| **Test case** | Báo cáo: phân quyền, kỳ thời gian Việt Nam và khung giờ cao điểm |
| **Related Use case** | UC08 — Báo cáo thống kê. |
| **Context** | Quản lý có quyền xem báo cáo; các vai trò còn lại dùng để thử phân quyền. Fixture DB kiểm thử tạo hóa đơn PAID với paid_at cố định để kiểm tra ranh giới; đây là dữ liệu tổng hợp có kiểm soát, không phải giao dịch thật hay chỉnh sửa hóa đơn production. |
| **Input Data** | HĐ1: 2 Cơm gà × 60.000 = 120.000 đ, paid_at=2026-05-01T16:59:59Z (23:59:59 ngày 01/05 Việt Nam), 2 khách. HĐ2: 5 Trà đào × 30.000 = 150.000 đ, paid_at=2026-05-01T17:00:00Z (00:00 ngày 02/05), 4 khách. Dữ liệu peak-hours có hai lượt lúc 12 giờ, một lượt 23 giờ ngày 01/05 và một lượt 0 giờ ngày 02/05. |
| **Expected Output** | 1. Phục vụ/Bếp/Thu ngân truy cập báo cáo bị từ chối (`403`). Kỳ from=to, from>to hoặc quá 365 ngày bị từ chối (`400`).<br>2. Kỳ [2026-05-01,2026-05-02) có doanh thu 120000, 1 hóa đơn, 2 khách; kỳ [2026-05-01,2026-05-03) có 270000, 2 hóa đơn, 6 khách. Kỳ tính theo ngày Việt Nam, ngày to được loại trừ.<br>3. Báo cáo hai ngày có 2 mốc ngày; top_items đứng đầu là Trà đào, số lượng 5. Nhóm theo tháng trong fixture có 1 mốc.<br>4. Peak-hours trả timezone Asia/Ho_Chi_Minh, đơn vị lượt phục vụ và đủ 24 giờ. Ngày 01/05: giờ 12 có 2 lượt, giờ 23 có 1, giờ 0 có 0; mở rộng hai ngày thì giờ 0 có 1.<br>5. Kỳ rỗng của peak-hours vẫn có 24 phần tử, tất cả visits=0. Doanh thu truy vấn theo invoices PAID, không tính từ các phiếu gọi món chưa thanh toán. |
| **Test steps** | 1. Thử đọc revenue/peak-hours bằng các vai trò không có quyền và bằng các khoảng ngày không hợp lệ.<br>2. Trong DB kiểm thử riêng, tạo các bản ghi lượt/đơn/hóa đơn và chi tiết cho hai mốc thời gian ranh giới.<br>3. Quản lý truy vấn revenue ngày 01/05, sau đó mở rộng đến trước 03/05 và đối chiếu tiền, hóa đơn, khách, series, top_items.<br>4. Đổi group=month và đối chiếu số mốc của fixture.<br>5. Tạo các lượt phục vụ ở mốc 12, 23 và 0 giờ Việt Nam; truy vấn peak-hours một ngày và hai ngày.<br>6. Truy vấn peak-hours kỳ rỗng tháng 06/2026; kiểm tra đủ 24 giờ và không có lượt. |
| **Actual Output** | Hai kiểm thử báo cáo ánh xạ đều Passed. Vai trò sai nhận 403; kỳ sai nhận 400. Doanh thu một ngày=120000, hai ngày=270000; số hóa đơn 1/2, khách 2/6; Trà đào đứng đầu với 5 phần. Peak-hours có đủ 24 giờ, số lượt ở 12/23/0 giờ đúng ranh giới Việt Nam; kỳ rỗng tất cả bằng 0. Phạm vi này kiểm chứng bằng API/DB fixture, chưa xác nhận báo cáo production. Căn cứ kiểm thử: [tests/reports.test.ts:12](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/reports.test.ts#L12); [tests/reports.test.ts:112](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/tests/reports.test.ts#L112); [apps/api/src/reports.ts:20](https://github.com/dhminh678/SE_RestoHub/blob/62a03894b14db7fac538200ef3010506b3fdf8fd/apps/api/src/reports.ts#L20). |
| **Result** | **Passed** |
