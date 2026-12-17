# Trả bàn chưa sử dụng dịch vụ — Issue #28

Phục vụ và Quản lý chọn bàn đang phục vụ, bấm **Trả bàn về trống**, nhập lý do rồi xác nhận. Chỉ được kết thúc lượt khi chưa có món, hoặc tất cả món đã được hủy. Không tạo hóa đơn, doanh thu hay phiếu xuất kho.

## Giao diện và món nháp

- Hộp thoại có nút **Quay lại**; hủy thao tác giữ nguyên phiếu đang soạn.
- Nếu có phiếu đang soạn trên thiết bị hoặc món `DRAFT` đã lưu trên máy chủ, phải đánh dấu đồng ý bỏ toàn bộ món nháp. Chỉ xóa phiếu trên thiết bị sau khi API trả thành công hoặc thiết bị nhận được trạng thái lượt đã kết thúc.
- Món nháp đã lưu chuyển sang `CANCELLED`, tăng `version` và ghi `cancel_reason`; không xóa bản ghi lịch sử.
- Còn món `QUEUED`, `COOKING`, `DONE` hoặc `SERVED` thì hiển thị lý do và khóa xác nhận. Backend kiểm tra lại dù thiết bị đang hiển thị dữ liệu cũ.
- Khi lỗi lưu, giữ lý do, lựa chọn xác nhận và phiếu đang soạn; tải lại dữ liệu máy chủ để hiển thị món vừa được gửi từ thiết bị khác. Khóa các nút gửi lặp khi đang xử lý.
- Lượt đã thanh toán tiếp tục dùng **Đã dọn xong**, không dùng thao tác trả bàn này.

## API

`POST /api/visits/:id/release` — chỉ `WAITER` và `MANAGER`.

```json
{
  "reason": "Khách rời đi trước khi gọi món",
  "discard_drafts": true
}
```

`reason` bắt buộc, bỏ khoảng trắng đầu/cuối và dài 1–500 ký tự. `discard_drafts` là boolean, mặc định `false`; bắt buộc `true` khi còn món nháp trên máy chủ. Phiếu đang soạn chưa gửi chỉ tồn tại trên thiết bị, giao diện tự yêu cầu xác nhận bỏ phiếu đó.

Thành công hoặc gửi lại sau khi đã trả bàn: HTTP `200`.

```json
{
  "visit_id": "12",
  "table_id": "3",
  "closed_at": "2026-12-17T08:30:00.000Z",
  "released_by": "2",
  "release_reason": "Khách rời đi trước khi gọi món"
}
```

Ví dụ ID và thời điểm chỉ minh họa. ID vẫn là chuỗi; timestamp của API có múi giờ.

| Mã | Trường hợp |
|---|---|
| `400` | ID, lý do hoặc kiểu `discard_drafts` không hợp lệ |
| `401` / `403` | Chưa đăng nhập / sai quyền |
| `404` | Không tìm thấy lượt |
| `409` | Còn món chưa hủy, chưa đồng ý bỏ nháp, lượt đã thanh toán hoặc trạng thái bàn không phù hợp |

## Transaction, lịch sử và thời gian thực

Khóa theo thứ tự **bàn → lượt → chi tiết món**, cùng thứ tự với thanh toán. Luồng tạo/gửi/sửa món cũng khóa lượt phục vụ. Nếu gửi món thắng trước, trả bàn bị từ chối; nếu trả bàn thắng trước, không tạo/gửi thêm món mới vào lượt đã đóng. Không cần khóa món trong thực đơn khi trả bàn nên không đảo thứ tự khóa của luồng báo hết món.

Trong cùng transaction: kiểm tra món, hủy nháp nếu có xác nhận, ghi `closed_at`, `released_by`, `release_reason`, rồi đặt bàn `AVAILABLE`. Bất kỳ bước nào lỗi thì hoàn tác toàn bộ. Sau commit mới phát `TABLE_UPDATED_EVENT` với payload `{ "id": "<table_id>" }` tới các thiết bị đã xác thực. Các màn hình dùng listener hiện có để tải lại dữ liệu, bao gồm món trong lượt và sơ đồ bàn; reconnect cũng tải lại từ API.

ID lượt là định danh tự nhiên cho việc gửi lại: không đóng thêm lượt, không ghi đè người/lý do/thời điểm ban đầu và không phát lại sự kiện. Yêu cầu cũ vẫn trả thông tin lượt cũ nếu bàn đã có khách mới; không thay đổi trạng thái lượt mới. Xếp khách sau khi trả bàn tạo ID lượt khác.

Phiếu đặt bàn đã nhận khách giữ trạng thái `SEATED`, không tự mở lại lịch cũ. Nếu còn lịch `ACTIVE` giữ chỗ cho bàn, `status` vật lý là `AVAILABLE` nhưng `display_status` vẫn có thể là `RESERVED` theo quy tắc hiện có. Thống kê doanh thu/khách đã thanh toán chỉ lấy hóa đơn `PAID`. Báo cáo giờ cao điểm vẫn đếm lượt đã xếp khách theo `opened_at`, kể cả lượt sau đó được trả sớm.

## Kiểm thử bàn giao

- `tests/table-release.test.ts`: phân quyền, dữ liệu không hợp lệ, audit, Socket.IO liên vai trò, gửi lại sau khi xếp khách mới, không tạo doanh thu; xác nhận bỏ nháp, rollback; chặn các trạng thái món còn phục vụ và lượt đã thanh toán; trả bàn đồng thời với tạo/gửi món; nâng cấp từ migration `001`–`007` giữ dữ liệu cũ.
- `tests/table-release-ui.test.ts`: Phục vụ hủy hộp thoại giữ giỏ; xác nhận bỏ nháp; lỗi lưu giữ nội dung; chống gửi lặp; Quản lý trả bàn có nháp đã lưu; chặn món còn xử lý; cập nhật từ thiết bị khác và request bị chặn khi có món vừa gửi.
- Các test tích hợp dùng PGlite mặc định; đặt `TEST_DATABASE_URL` để chạy cùng bộ test trên PostgreSQL 16 theo `README.md`. Kiểm thử PGlite không thay thế xác nhận thứ tự khóa dưới tải đồng thời trên PostgreSQL thật.
- Bộ kiểm tra ID dùng `pipe` để chỉ gọi `BigInt` sau khi chuỗi đạt định dạng, tránh trả `500` với ID như `bad`. Test thu hồi phiên trong `workspace-ui.test.ts` chấp nhận việc request đang chờ đã nhận `401` và ứng dụng đã quay về đăng nhập trước khi bấm Làm mới; vẫn kiểm tra thông báo và xóa session.

### Kết quả kiểm tra ngày 17/12/2026

Mã nguồn trong patch được phát triển từ `main` tại `3f4c61a`, dùng Node.js `24.24.0` và npm `11.21.3` trên Linux.

| Kiểm tra | Kết quả |
|---|---|
| `npm run check` | Đạt cho API, web và tests |
| `npm run build` | Đạt cho API và Vite frontend |
| `npm test` — PGlite | 127/127 đạt, không bỏ qua test |
| `npm test` với `TEST_DATABASE_URL` — PostgreSQL `16.11` | 127/127 đạt, bao gồm race trả bàn/tạo món/gửi phiếu |
| Migration trên PostgreSQL 16 | Chạy `001`–`008` trên database mới; chạy lại không áp dụng thêm; ledger có đúng 8 dòng |
| Nâng cấp dữ liệu trước `008` | Test giữ nguyên lượt đang mở/đã đóng, thêm audit nullable và kiểm tra ràng buộc audit |
| Chromium `158.0.8127.0` | Kiểm tra Phục vụ `390×844`, Quản lý `1440×900`, hủy xác nhận giữ giỏ, đồng ý bỏ nháp, không tạo hóa đơn, xếp khách lượt mới, cập nhật liên thiết bị và chặn trả bàn khi còn món |

Kết quả trên là kiểm tra cục bộ. GitHub Actions cần xác nhận lại trên commit PR trước khi merge.

Ảnh minh chứng từ database demo cục bộ:

- [Phục vụ xác nhận bỏ phiếu đang soạn, 390×844](evidence/table-release/waiter-confirm-390.png).
- [Bàn về Trống và sẵn sàng xếp khách, 390×844](evidence/table-release/waiter-released-390.png).
- [Chặn trả bàn khi còn món chưa hủy, 390×844](evidence/table-release/waiter-blocked-390.png).
- [Quản lý nhập lý do và xác nhận, 1440×900](evidence/table-release/manager-confirm-1440.png).
