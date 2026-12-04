# Đối chiếu phạm vi triển khai RestoHub

[design.md](design.md) mô tả kiến trúc đích. [architecture.md](architecture.md) ghi cấu trúc đang chạy. Bản khởi tạo dùng Node.js 24 và TypeScript cho frontend lẫn backend. Nhà hàng vận hành từ một PostgreSQL dùng chung.

| Yêu cầu | Phần đã triển khai |
|---|---|
| UC01 / FR-AUTH | Đăng nhập, đăng xuất, JWT gắn với phiên, ngừng tài khoản và quản lý vai trò. RBAC kiểm tra tại API. Socket.IO xác thực phiên khi kết nối. |
| UC02 / FR-MENU | Thêm/sửa/tìm nhóm và món, trạng thái phục vụ, URL ảnh, quyền Bếp báo hết món. |
| UC03 / FR-TABLE | Quản lý sức chứa và thứ tự bàn, đặt/sửa/hủy lịch, chống trùng khoảng giờ, xếp khách và xác nhận dọn bàn. |
| UC04–05 / FR-ORDER | Thêm món theo lượt, gửi bếp, kiểm tra phiên bản món, sửa/hủy có xác nhận của Phục vụ sau khi trao đổi với Bếp, ghi nhận tiến độ và phát sự kiện cho nhóm vai trò. |
| UC06 / FR-PAY | Xem trước, kiểm tra lại số tiền, mã giảm giá hoặc giảm theo số tiền, xác nhận thanh toán, lưu hóa đơn bất biến, tra cứu và in bằng trình duyệt. QR/thẻ được ghi nhận theo xác nhận của thu ngân. |
| UC07 / FR-INV | Danh mục, nhập/xuất nhiều dòng, kiểm tra tồn, hoàn tác toàn phiếu khi thất bại, cảnh báo và đối chiếu số đếm. |
| UC08 / FR-REP | Doanh thu theo ngày/tuần/tháng, hóa đơn đã thanh toán, khách, bàn đang phục vụ và món bán chạy. |

## API và dữ liệu

- API nằm dưới `/api`. Đăng nhập qua `POST /api/auth/login`, gửi token bằng `Authorization: Bearer <token>` cho các yêu cầu tiếp theo. Socket.IO dùng `auth.token` khi kết nối.
- API dùng chuỗi thập phân cho ID và số tiền để giữ độ chính xác. Số lượng món là số nguyên. Số lượng kho là chuỗi, hỗ trợ ba chữ số thập phân.
- `POST /visits/:id/orders` nhận `request_id` dạng UUID, `items` và `send`. Giao diện gửi trực tiếp với `send: true`. API còn hỗ trợ lưu nháp và gửi qua `POST /orders/:id/send`.
- `POST /visits/:id/invoice-preview` trả `quote_key`. `POST /visits/:id/checkout` nhận khóa đó, phương thức, UUID và các thông tin xác nhận thu tiền. Các lần gửi lại giữ UUID và thông tin gốc.
- `POST /stock-receipts` và `POST /stock-issues` dùng `request_id` để gửi lại an toàn. Lưu phiếu và cập nhật tồn diễn ra trong một giao dịch.
- Có thể tạo mã giảm giá bằng `POST /vouchers` với tài khoản Quản lý. Trường bắt buộc gồm `code`, `discount_type` (`FIXED` hoặc `PERCENT`), `discount_value` dạng chuỗi, `valid_from`, `valid_until` dạng ISO có múi giờ. `min_subtotal` là số tiền hàng tối thiểu, mặc định bằng 0.
- Báo cáo nhận `from` và `to` theo định dạng `YYYY-MM-DD`, tính từ ngày đầu đến trước ngày cuối theo giờ Việt Nam. `group` nhận `day`, `week` hoặc `month`.
- Migration có thêm các trường nhận diện lần gửi lại trong `orders` và `invoices`, cùng khóa xem trước hóa đơn. Các trường này bổ sung cho lược đồ trong tài liệu thiết kế.

## In hóa đơn qua trình duyệt (RH-10, phạm vi bàn giao RH-13)

Bản demo dùng hộp thoại in của trình duyệt. Thu ngân có thể mở ngay hóa đơn sau khi thanh toán hoặc vào **Hóa đơn đã thanh toán → Tra cứu → Xem hóa đơn**, rồi bấm **In hóa đơn**. Chọn khổ giấy trong hộp thoại. Bố cục hóa đơn rộng tối đa 72 mm, phù hợp với khổ 80 mm có lề 4 mm mỗi bên. Có thể chọn **Lưu dưới dạng PDF** để nghiệm thu.

Bản in lấy mã, số bàn, danh sách món, giảm giá, tổng tiền và thời gian thanh toán từ hóa đơn đã lưu. Lệnh in chỉ chạy trên trình duyệt. Hủy in hoặc máy in gặp lỗi không làm thay đổi trạng thái thanh toán. Nếu mất mạng khi đã mở hóa đơn, vẫn có thể in từ nội dung đang hiển thị. Nếu cần tra cứu lại, kết nối lại rồi mở đúng mã hóa đơn.

Đã kiểm tra với Thu ngân trên Chromium ở 1440×900 và xuất PDF khổ 80 mm. Bản in chỉ có hóa đơn, với tổng thanh toán 117.000 ₫ sau giảm 13.000 ₫. Kiểm thử tự động thay `window.print` bằng hàm trả về ngay để mô phỏng kết thúc thao tác in, sau đó bật chế độ offline, tải lại trang khi online, tra cứu và in lại. Mã, nội dung và số lượng hóa đơn trong CSDL giữ nguyên. Hộp thoại in tương tác chưa được kiểm tra thủ công trong lần chạy tự động này.

Theo phạm vi đã chốt cho Issue #11, nghiệm thu bằng bản xem trước trình duyệt hoặc PDF. Tình huống hết giấy trên máy in vật lý được ghi là chưa kiểm thử và nằm ngoài phạm vi bản demo này. `window.print()` mở hộp thoại in và trả về `undefined`; ứng dụng không nhận được xác nhận đã in ra giấy. Khi thiết bị in gặp lỗi, Thu ngân xử lý trên thiết bị/hệ điều hành, rồi mở lại hóa đơn cũ để in lại. Không suy ra kết quả in vật lý từ sự kiện `afterprint`.

Trước khi đóng Issue #11, chạy `npm run check`, `npm run build` và `npm test` trên commit của PR. Workflow `.github/workflows/ci.yml` chạy cả ba lệnh khi mở hoặc cập nhật PR và khi push lên `main`. Ghi link lần chạy thành công trong PR. Kết quả deploy Vercel chỉ xác nhận phần build/deploy tương ứng.

## Phần còn mở

- Thiết kế đích bổ sung Outbox Worker, scheduler đặt bàn, audit và API mới. Backend hiện phát sự kiện sau khi thao tác ghi thành công. Cơ sở dữ liệu hiện có một hóa đơn theo `table_visits.id`, với nhiều phiếu gọi món cho một lượt.

- Tải ảnh và nén ảnh trong ứng dụng. Bản hiện tại dùng URL ảnh.
- Màn hình quản lý mã giảm giá. Bản hiện tại cung cấp API tạo mã.
- Âm báo KDS, bộ đếm thời gian chờ, báo cáo giờ cao điểm và xuất báo cáo Excel/PDF.
- Kiểm thử đa thiết bị và đo các mục tiêu NFR trên môi trường triển khai.
- Triển khai nhiều tiến trình API cần cơ chế Socket.IO và bộ đếm đăng nhập dùng chung. Bản hiện tại dùng một tiến trình.
