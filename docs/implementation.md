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

## Ngày giờ và đặt bàn

Giao diện và bản in dùng `dd/mm/yyyy HH:mm`, hệ 24 giờ theo `Asia/Ho_Chi_Minh`. Đặt bàn nhập một ngày chung cùng hai giờ; danh sách hiển thị ngày một lần và khoảng giờ. API tạo/sửa từ chối lịch khác ngày Việt Nam. Timestamp lưu trữ và định dạng ISO của API giữ nguyên. Quy tắc lịch cũ, kết quả kiểm thử và ảnh minh chứng: [date-time.md](date-time.md).

## Trả bàn chưa sử dụng dịch vụ

Phục vụ và Quản lý trả bàn về Trống khi chưa có món hoặc mọi món đã hủy. Cần xác nhận và lý do; món nháp chỉ được bỏ sau khi đồng ý. Lưu người/thời điểm/lý do kết thúc lượt, giữ lịch sử và không tạo hóa đơn. API khóa bàn/lượt trong transaction, xử lý gửi lại theo ID lượt và phát `TABLE_UPDATED_EVENT` sau commit. Chạy migration `008_release_unused_visit.sql` trước API mới; xem hợp đồng và hướng dẫn merge tại [table-release.md](table-release.md).

## Quản lý và xóa mềm thực đơn

Quản lý có thể đổi tên nhóm, xóa nhóm trống và xóa mềm món. Phiếu đang soạn cảnh báo món không còn phục vụ, đơn đã gửi và hóa đơn lịch sử tiếp tục hoạt động. Cần chạy migration `002_menu_soft_delete.sql` trước backend mới. API, quy tắc xóa và hướng dẫn triển khai nằm trong [menu-management.md](menu-management.md).

## Kho và nguyên liệu

Quản lý thêm/sửa nguyên liệu bằng hộp thoại, chọn một trong sáu đơn vị và xóa mềm nguyên liệu đã hết tồn. Quản lý/Kho bếp/KDS đồng bộ qua `INVENTORY_UPDATED_EVENT`; số lượng hiển thị từ một đến ba chữ số thập phân tùy phần lẻ, không còn đơn giá hoặc giá trị tồn kho trên giao diện. Giữ lịch sử và độ chính xác dữ liệu cũ. Mã đã xóa có thể tái sử dụng, lịch sử vẫn giữ ID cũ. Cần migration `005_ingredient_soft_delete.sql` và `006_ingredient_active_code_unique.sql`; hợp đồng API, tương thích đơn vị cũ và thứ tự triển khai tại [inventory-controls.md](inventory-controls.md).

## Kiểm kê kho

Bếp và Quản lý lập/sửa phiếu kiểm kê nháp; Quản lý xác nhận để điều chỉnh tồn. Dòng trống được bỏ qua, lịch sử ghi nhận số trước/sau và người xác nhận. Phiên bản tồn/phiếu chặn dữ liệu cũ và gửi lặp; phiếu đã xác nhận không sửa/xóa. Thay phần đối chiếu tạm trên màn hình bằng hộp thoại và tab Kiểm kê. Cần migration `007_stock_counts.sql`; xem [stock-counts.md](stock-counts.md).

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

Bản in lấy mã, số bàn, danh sách món, giảm giá, tổng tiền và thời gian thanh toán từ hóa đơn đã lưu. Mã giảm giá được hiển thị khi hóa đơn có `voucher_code`. Thành phần hóa đơn dùng chung nằm trong `apps/web/src/receipt.tsx`. Nút **In hóa đơn** gọi `window.print()`. Luồng này không gửi yêu cầu xác nhận thanh toán. Nếu cần tra cứu lại hóa đơn khi mất mạng, kết nối lại rồi mở đúng mã hóa đơn.

Bộ kiểm thử được bàn giao trong `tests/checkout.test.ts` kiểm tra API thanh toán và tra cứu hóa đơn. Sau thanh toán, test gọi `GET /api/invoices/:id` hai lần và đối chiếu toàn bộ dữ liệu trả về với hóa đơn đã lưu. Truy vấn CSDL xác nhận lượt phục vụ vẫn có đúng một hóa đơn ở trạng thái `PAID`. Test cũng kiểm tra gửi lại yêu cầu thanh toán với cùng `request_id` trả về cùng hóa đơn và các yêu cầu xung đột bị từ chối.

Test trong `tests/cashier-ui.test.ts` mở hóa đơn qua giao diện Thu ngân và kiểm tra mã voucher đã lưu, trường hợp voucher rỗng và phản hồi cũ thiếu `voucher_code`. Test dùng JSDOM, thay `window.print` bằng hàm đếm số lần gọi và chặn fetch để mô phỏng mất mạng. Khi bấm **In hóa đơn**, test xác nhận hàm in được gọi, không có request mới và nội dung hóa đơn giữ nguyên. Sau khi khôi phục fetch, test đối chiếu dữ liệu API và xác nhận đúng một hóa đơn `PAID` cho lượt phục vụ. Kiểm thử API cũng đối chiếu mã voucher sau khi voucher bị ngừng kích hoạt.

Các kết quả trên xác nhận hành vi API, DOM và lời gọi hàm in. Hộp thoại trình duyệt, bản in/PDF và chuyển offline trên trình duyệt thật còn chờ nghiệm thu, cần ghi bằng chứng riêng theo checklist dưới đây.

Các bước kiểm tra trình duyệt còn chờ thực hiện:

- [ ] Với tài khoản Thu ngân ở 1440×900, mở hóa đơn đã thanh toán, bấm **In hóa đơn** và chọn **Lưu dưới dạng PDF**. So sánh mã, bàn, thời gian, món, giảm giá và tổng tiền với hóa đơn đã lưu. Ghi trình duyệt, khổ giấy, commit và đính kèm bản PDF hoặc ảnh xem trước.
- [ ] Hủy hộp thoại in, tra cứu lại và in lại đúng mã hóa đơn. Xác nhận dữ liệu hóa đơn giữ nguyên và CSDL vẫn có đúng một hóa đơn `PAID` cho lượt phục vụ.
- [ ] Mở sẵn hóa đơn, chuyển trình duyệt sang offline rồi thử in nội dung đang hiển thị. Kết nối lại, tải lại trang, tra cứu và in lại. Ghi kết quả thực tế và kiểm tra lại mã, nội dung cùng số lượng hóa đơn.

Theo phạm vi đã chốt cho Issue #11, nghiệm thu bằng bản xem trước trình duyệt hoặc PDF. Tình huống hết giấy trên máy in vật lý được ghi là chưa kiểm thử và nằm ngoài phạm vi bản demo này. `window.print()` mở hộp thoại in và trả về `undefined`; ứng dụng không nhận được xác nhận đã in ra giấy. Khi thiết bị in gặp lỗi, Thu ngân xử lý trên thiết bị/hệ điều hành, rồi mở lại hóa đơn cũ để in lại. Không suy ra kết quả in vật lý từ sự kiện `afterprint`.

Trước khi đóng Issue #11, chạy `npm run check`, `npm run build` và `npm test` trên commit của PR. Workflow `.github/workflows/ci.yml` chạy cả ba lệnh khi mở hoặc cập nhật PR và khi push lên `main`. Ghi link lần chạy thành công trong PR. Kết quả deploy Vercel chỉ xác nhận phần build/deploy tương ứng.

## Phần còn mở

- Thiết kế đích bổ sung Outbox Worker, scheduler đặt bàn, audit và API mới. Backend hiện phát sự kiện sau khi thao tác ghi thành công. Cơ sở dữ liệu hiện có một hóa đơn theo `table_visits.id`, với nhiều phiếu gọi món cho một lượt.

- Tải ảnh và nén ảnh trong ứng dụng. Bản hiện tại dùng URL ảnh.
- Màn hình quản lý mã giảm giá. Bản hiện tại cung cấp API tạo mã.
- Âm báo KDS, bộ đếm thời gian chờ, báo cáo giờ cao điểm và xuất báo cáo Excel/PDF.
- Kiểm thử đa thiết bị và đo các mục tiêu NFR trên môi trường triển khai.
- Triển khai nhiều tiến trình API cần cơ chế Socket.IO và bộ đếm đăng nhập dùng chung. Bản hiện tại dùng một tiến trình.
