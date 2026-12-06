# Quy ước ngày giờ và lịch đặt bàn

## Phạm vi thay đổi

- Mọi thời điểm trên giao diện, tra cứu hóa đơn và bản in dùng `dd/mm/yyyy HH:mm`, hệ 24 giờ, múi giờ `Asia/Ho_Chi_Minh`.
- Các ngày lịch trên báo cáo dùng `dd/mm/yyyy`; nhãn khung giờ dùng `HH:mm`.
- Biểu mẫu tạo/sửa đặt bàn có một **Ngày đặt bàn**, một **Từ giờ**, một **Đến giờ**. Ngày được nhập một lần, dùng chung cho hai mốc giờ.
- Danh sách đặt bàn hiển thị hai dòng: ngày chung và khoảng giờ. Phiếu đặt bàn trong màn hình xếp khách cũng dùng một ngày chung.

Ví dụ nhập `03/12/2027`, `15:30`, `17:00`; danh sách hiển thị:

```text
03/12/2027
15:30 – 17:00
```

Ô nhập dùng văn bản với nhãn và hướng dẫn định dạng, để trình duyệt tiếng Anh không đổi cách nhập thành tháng/ngày hay AM/PM. Chấp nhận ngày/tháng một hoặc hai chữ số, ví dụ `2/2/2027`, `2/02/2027`, `02/2/2027`; tự chuẩn hóa thành `02/02/2027` khi rời ô ngày đặt bàn hoặc sau khi lưu. Không hiển thị dòng hướng dẫn định dạng phía trên biểu mẫu đặt bàn. Có thể nhập bằng bàn phím, dán dữ liệu; bàn phím văn bản trên điện thoại cho phép nhập `/` và `:`. Không phụ thuộc bộ chọn ngày giờ mặc định của hệ điều hành.

## Dữ liệu gửi API và lưu trữ

Định dạng hiển thị không thay đổi hợp đồng API hoặc kiểu lưu trữ:

- `starts_at`, `ends_at`, thời hạn voucher vẫn là timestamp ISO 8601 có múi giờ; PostgreSQL lưu `TIMESTAMPTZ`.
- Frontend ghép ngày chung với mỗi giờ theo `+07:00`, sau đó gửi ISO UTC. `03/12/2027 15:30` tương ứng `2027-12-03T08:30:00.000Z`.
- Bộ lọc báo cáo nhập `dd/mm/yyyy`, chuyển thành `YYYY-MM-DD` khi gọi API. Ngày kết thúc vẫn loại trừ theo hợp đồng hiện tại.
- Backend kiểm tra cùng **ngày Việt Nam**, không so sánh phần ngày UTC và không dùng múi giờ của máy chủ.
- Frontend từ chối ngày không tồn tại, năm nhuận sai, giờ không hợp lệ và giờ kết thúc không sau giờ bắt đầu. API kiểm tra lại trên cả tạo và sửa, bao gồm request gọi trực tiếp.
- Giữ nguyên kiểm tra sức chứa, thời gian bắt đầu trong tương lai, khóa bàn và chống trùng lịch hiện có. Không thay đổi nghiệp vụ xếp khách, gọi món, thanh toán hoặc dọn bàn.
- Lỗi giữ nguyên nội dung biểu mẫu, không tự chuyển giờ kết thúc sang ngày hôm sau.

Không cần migration hoặc biến môi trường mới. Không cập nhật hàng loạt thời điểm cũ. Ràng buộc cùng ngày áp dụng cho các lần tạo/sửa nội dung lịch qua API; dữ liệu cũ qua ngày vẫn có thể đọc và hủy.

## Lịch cũ

- Lịch trong cùng ngày hiển thị ngày một lần. Mở sửa chuyển đúng về một ngày và hai giờ Việt Nam.
- Khi chỉ sửa ghi chú/thông tin khách, các mốc giờ không đổi giữ nguyên timestamp cũ, kể cả phần giây. Khôi phục timestamp gốc trước khi kiểm tra thứ tự thời gian; lịch cũ dài dưới một phút vẫn sửa được thông tin khách/ghi chú.
- Lịch qua ngày hiển thị đầy đủ hai ngày, hai giờ và cảnh báo.
- Mở sửa lịch qua ngày tiếp tục hiển thị khoảng gốc trong cảnh báo. Người dùng phải chủ động thay ngày hoặc giờ để điều chỉnh về một ngày hợp lệ; sửa ghi chú rồi lưu ngay bị chặn. So sánh giá trị cuối cùng của ngày và hai giờ với giá trị ban đầu: xóa rồi nhập lại, đổi rồi khôi phục đúng giá trị cũ, hoặc nhập cùng ngày theo cách viết ngắn như `3/12/2027`, vẫn bị chặn. Không âm thầm thay ngày kết thúc.

## Kiểm thử tự động

Từ thư mục gốc, với Node.js 24:

```bash
npm ci --include=dev
npm run check
npm run build
npm test
```

`tests/date-time.test.ts` kiểm tra:

- Parse ngày/tháng đúng thứ tự, chấp nhận một hoặc hai chữ số; hiển thị đủ số 0. Kiểm tra ngày không tồn tại, năm nhuận, giờ 24h.
- Chuyển đổi và định dạng không đổi khi thiết bị dùng UTC, Los Angeles hoặc Tokyo.
- API tạo/sửa lịch cùng ngày Việt Nam; chặn lịch qua ngày dù cùng ngày UTC; chấp nhận lịch cùng ngày Việt Nam dù khác ngày UTC.
- Không ghi đè dữ liệu khi sửa thất bại; vẫn chặn trùng lịch và vượt sức chứa.
- Luồng giao diện tạo, tải lại, mở sửa, lưu sửa, hiển thị ngày một lần và giữ form khi lỗi.
- Lịch cũ qua ngày cần điều chỉnh rõ ràng; sửa ghi chú giữ nguyên hai timestamp của lịch cũ trong ngày, kể cả lịch `15:30:10`–`15:30:20`. Lịch qua ngày không được lưu nếu chỉ sửa ghi chú và xóa/nhập lại ngày, giờ cũ; kiểm tra cả request không được gửi và dữ liệu lưu không thay đổi.
- Bộ lọc báo cáo gửi ngày ISO đúng hợp đồng; voucher nhập theo giờ Việt Nam.

Các fixture đặt bàn được điều chỉnh để vẫn nằm trong cùng ngày Việt Nam khi bộ test chạy gần nửa đêm. Các kiểm thử trùng lịch, giờ liền kề và xếp khách theo lịch vẫn giữ nguyên mục đích.

## Kết quả kiểm chứng bản bàn giao

- `npm run check`: đạt.
- `npm run build`: đạt.
- `npm test`: 70 kiểm thử đạt, 0 lỗi, chạy với PGlite.
- Kiểm tra giao diện bằng Playwright với Chromium headless `158.0.8127.0`, API thật và dữ liệu demo cục bộ:

| Ngôn ngữ trình duyệt | Múi giờ thiết bị | Kích thước | Tạo, tải lại, mở sửa, chặn qua ngày |
|---|---|---|---|
| `en-US` | `America/Los_Angeles` | `1440×900` | Đạt |
| `en-US` | `America/Los_Angeles` | `390×844` | Đạt |
| `vi-VN` | `Asia/Ho_Chi_Minh` | `1440×900` | Đạt |
| `vi-VN` | `Asia/Ho_Chi_Minh` | `390×844` | Đạt |

Đã kiểm tra nhập bằng bàn phím và không tràn ngang toàn trang; bảng có vùng cuộn ngang riêng khi cần.

Ảnh từ phiên kiểm tra trên Chromium:

- [Biểu mẫu 390×844, en-US](evidence/date-time/form-390-en-US.png).
- [Danh sách sau khi lưu 1440×900, en-US](evidence/date-time/list-1440-en-US.png).
- [Từ chối lịch qua ngày 390×844, vi-VN](evidence/date-time/reject-overnight-390-vi-VN.png).

## Trạng thái nghiệm thu PR #31

- Commit `1437266` đã có check GitHub Actions `verify` thành công. Workflow chạy Node.js 24, `npm run check`, `npm run build`, migration và `npm test` với PostgreSQL 16 qua `TEST_DATABASE_URL`. Kết quả tại commit này là **70/70**, thay cho số 69/69 trong mô tả PR. [Kết quả CI](https://github.com/dhminh678/SE_RestoHub/actions/runs/47609276582/job/145954980716).
- Tác giả đã đánh dấu hoàn tất nghiệm thu Chrome và Edge bản cài chính thức trong PR #31. Đây là xác nhận thủ công của tác giả. Các lượt Chromium tự động và ảnh ở trên được thực hiện riêng. [Xác nhận trong PR](https://github.com/dhminh678/SE_RestoHub/pull/31).
- Khi thêm commit mới, kết quả CI gắn với commit mới được dùng để nghiệm thu bản cuối của PR.
- Hai ô ngày lọc báo cáo chuẩn hóa về `dd/mm/yyyy` khi rời ô. Ngày không hợp lệ được giữ để sửa.
- Biểu đồ doanh thu trên vùng rộng giữ các mốc ngày hiện có. Trên vùng rộng tối đa 520px, trục X hiển thị tối đa ba nhãn đầy đủ năm, tăng cỡ chữ và giữ toàn bộ điểm dữ liệu cùng ngày trong tooltip.
- Màn hình voucher dùng nhãn trường và placeholder ngày giờ để hướng dẫn nhập.

Kiểm tra bổ sung cho review PR #31 đã chạy với Chromium headless, biểu đồ có 7 và 8 điểm ở `390×900` và `1440×900`. Các nhãn ngày hiển thị không chồng nhau, số điểm dữ liệu được giữ đủ, hai ô lọc chuẩn hóa khi rời ô và dòng hướng dẫn voucher đã được gỡ.

- [Biểu đồ 390px](evidence/date-time/revenue-chart-390.png).
- [Biểu đồ 1440px](evidence/date-time/revenue-chart-1440.png).

## Các bước chạy lại nghiệm thu

1. Áp dụng patch, chạy ba lệnh kiểm tra ở trên; khởi động ứng dụng theo `README.md`.
2. Mở Chrome rồi Edge; mỗi trình duyệt kiểm tra với ngôn ngữ tiếng Việt và tiếng Anh.
3. Đăng nhập Phục vụ, mở **Đặt bàn → Tạo đặt bàn**. Kiểm tra ở `390×844` và `1440×900`; nhập ngày còn trong tương lai, từ `15:30`, đến `17:00`.
4. Lưu, xác nhận ngày chỉ xuất hiện một lần và khoảng giờ ở dòng kế tiếp; tải lại, mở sửa, xác nhận các giá trị không bị đảo ngày/tháng hoặc lệch giờ.
5. Thử `31/02/2027`, `29/02/2027`, `24:30`, giờ kết thúc bằng/bé hơn giờ bắt đầu, bỏ trống ngày/giờ; xác nhận thông báo và form còn nguyên. `29/02/2028` phải được nhận là ngày lịch hợp lệ (nếu ngày đó đã qua, dùng năm nhuận tương lai để kiểm tra lưu lịch).
6. Thử `23:00`–`01:00`, xác nhận bị chặn, không tự chuyển ngày. Kiểm tra lại khi thiết bị dùng múi giờ khác Việt Nam.
7. Với dữ liệu thử riêng có lịch cũ qua ngày, xác nhận hiển thị đủ hai ngày và cảnh báo, không thể lưu sửa ghi chú khi chưa chủ động điều chỉnh khoảng ngày/giờ.
8. Kiểm tra Quản lý: bộ lọc báo cáo, voucher, lịch đặt bàn; Thu ngân: tra cứu và bản xem trước in hóa đơn, đều dùng ngày đủ bốn chữ số và giờ 24h.
9. Đối chiếu kết quả CI của commit cuối và cập nhật mô tả PR thành 70/70 tests. Đính kèm minh chứng bổ sung nếu có lượt nghiệm thu mới.
