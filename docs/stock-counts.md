# Kiểm kê và điều chỉnh tồn kho

Chức năng này bổ sung cho hai patch Kho trước đó, bao gồm sửa review dùng lại mã nguyên liệu và hiển thị tối đa ba chữ số thập phân. Migration mới là `007_stock_counts.sql`; không sửa các migration 001–006 đã chạy.

## Sử dụng

1. Quản lý mở **Kho nguyên liệu**, Bếp mở **Kho bếp**. Bấm **Kiểm kê kho** trên tab Tồn kho hoặc **Lập phiếu kiểm kê** trên tab Kiểm kê để mở hộp thoại.
2. Nhập số thực đếm cho các nguyên liệu đã kiểm tra. Ô bỏ trống được bỏ qua; nhập `0` là xác nhận đã đếm và số thực tế bằng 0. Mỗi phiếu cần ít nhất một dòng và tối đa 500 dòng.
3. Ghi nguyên nhân tại dòng hoặc ghi chú chung, rồi **Lưu nháp kiểm kê**. Tồn kho chưa thay đổi. Số lượng hỗ trợ ba chữ số thập phân; danh sách dùng `12,0`, `1,234`, `0,005`.
4. Trên tab **Kiểm kê**, bấm **Xem phiếu** để đối chiếu số trước, thực đếm, chênh lệch và người lập. Bếp chỉ sửa nháp của mình; Quản lý sửa được mọi nháp.
5. Quản lý bấm **Xác nhận kiểm kê**, đọc hộp thoại và xác nhận. Nếu có chênh lệch, cần nguyên nhân ở từng dòng hoặc ghi chú chung. Khi còn thiếu, màn hình nhắc chọn **Sửa phiếu kiểm kê** và khóa nút xác nhận; bổ sung lý do hoặc ghi chú chung sẽ mở lại nút. Phiếu không có chênh lệch không bắt buộc lý do. Backend vẫn kiểm tra lại. Bếp không có quyền xác nhận.
6. Hệ thống điều chỉnh tồn theo số thực đếm trong một transaction và phát cập nhật cho Quản lý/Bếp. Số tồn bằng hoặc dưới ngưỡng an toàn vẫn báo Sắp hết; ngưỡng không tự thay đổi.
7. Phiếu đã xác nhận giữ người/thời điểm xác nhận và các dòng trước–sau; không được sửa/xóa. Khi phát hiện sai sót, lập phiếu kiểm kê tiếp theo với lý do điều chỉnh.

Phiếu kiểm kê đã xác nhận và các dòng chênh lệch là lịch sử điều chỉnh tồn. Không tạo phiếu nhập có nhà cung cấp giả hoặc phiếu xuất trùng cho cùng lần kiểm kê. Phiếu nhập/xuất thông thường tiếp tục ở hai tab riêng, không có đơn giá.

## Khi có thay đổi trong lúc kiểm kê

Kho không bị khóa trong thời gian người dùng nhập form hoặc giữ phiếu nháp. Mỗi nguyên liệu có `stock_version`, tăng khi số tồn, đơn vị hoặc trạng thái xóa thay đổi. Kể cả nhập rồi xuất cùng số lượng để số tồn quay lại mức cũ, phiên bản vẫn tăng.

- Lúc mở form, giữ snapshot số tồn và phiên bản; cập nhật Socket.IO không âm thầm thay snapshot hoặc số thực đếm đang nhập.
- API từ chối lưu/xác nhận khi snapshot không còn phù hợp. Toàn bộ transaction được rollback, không điều chỉnh một phần phiếu.
- Trong **Sửa phiếu kiểm kê**, bấm **Lấy tồn mới để kiểm đếm lại**. Dòng có phiên bản thay đổi được cập nhật snapshot và xóa số thực đếm để người dùng kiểm đếm lại. Những dòng không đổi và ghi chú được giữ.
- Dòng đã xóa còn số thực đếm được cảnh báo; có thể bỏ khỏi phiếu. Khi bỏ dòng hoặc lấy tồn mới làm số thực đếm của dòng đã xóa thành trống, dòng đó được ẩn khỏi bảng. Đây chỉ là thay đổi form; lưu nháp mới cập nhật các dòng trong CSDL. Nguyên liệu mới dùng lại mã cũ có ID riêng, không thay thế dòng lịch sử.
- Nếu người khác sửa cùng phiếu, phiên bản phiếu khác sẽ bị từ chối; đóng và mở lại phiếu để lấy bản hiện hành.

## API

ID, số lượng và `stock_version` là chuỗi; `version` của phiếu là số nguyên. Mọi endpoint nằm dưới `/api`.

| Endpoint | Quyền | Kết quả |
|---|---|---|
| `GET /stock-counts` | MANAGER, CHEF | 100 phiếu mới nhất cùng số dòng và số dòng có chênh lệch |
| `GET /stock-counts/:id` | MANAGER, CHEF | Header và snapshot các dòng |
| `POST /stock-counts` | MANAGER, CHEF | Tạo nháp, `201`; retry giống hệt trả `200` |
| `PATCH /stock-counts/:id` | MANAGER hoặc CHEF là người lập | Sửa nháp, kiểm tra phiên bản phiếu và tồn |
| `POST /stock-counts/:id/confirm` | MANAGER | Xác nhận và điều chỉnh tồn một lần |

Ví dụ tạo phiếu, lấy `stock_version` hiện hành từ `GET /ingredients`:

```json
{
  "request_id": "36efb199-c576-4b05-8f6c-662939ec853d",
  "note": "Kiểm kê cuối ca",
  "items": [
    {
      "ingredient_id": "1",
      "actual_qty": "9.500",
      "stock_version": "4",
      "reason": "Hao hụt khi sơ chế"
    }
  ]
}
```

PATCH nhận `note`, `items` như trên và `version` hiện hành của phiếu. Không nhận snapshot số tồn/đơn vị do client tự gán: backend khóa và lấy từ nguyên liệu tương ứng.

Xác nhận nhận:

```json
{
  "request_id": "5a1d2b5c-314a-4c7f-bfc5-f56a26ab938b",
  "version": 1
}
```

Tạo và xác nhận dùng UUID cố định khi gửi lại cùng thao tác. UUID tạo phiếu được đối chiếu với người lập và payload chuẩn hóa. Xác nhận lặp với cùng UUID, người xác nhận và phiên bản gốc trả lại phiếu đã xác nhận, không đổi tồn hoặc phát sự kiện lần nữa. Đổi UUID sau xác nhận trả `409`. PATCH dùng optimistic locking bằng `version`; một bản sửa không thể ghi đè bản mới hơn.

`INVENTORY_UPDATED_EVENT` với `{count_id, kind: 'COUNT'}` chỉ phát cho MANAGER/CHEF sau commit khi tạo, sửa hoặc xác nhận mới. Workspace tải lại lịch sử/tồn; Kho bếp và biểu mẫu xuất nhanh tại KDS dùng dữ liệu tồn mới qua cơ chế tải lại hiện có. Retry không phát trùng sự kiện.

## Dữ liệu và đồng thời

- `ingredients.stock_version` cùng trigger theo dõi số tồn/đơn vị/xóa; không làm tròn hay thay đổi dữ liệu tồn cũ.
- `stock_counts` lưu người lập, ghi chú, phiên bản, trạng thái DRAFT/CONFIRMED, người/thời điểm xác nhận và thông tin idempotency.
- `stock_count_items` lưu ID nguyên liệu, mã/tên/đơn vị snapshot, số trước, số thực đếm, chênh lệch chính xác tính ở PostgreSQL, phiên bản tồn và nguyên nhân.
- Khóa header phiếu trước, khóa nguyên liệu theo thứ tự ID. Sửa/xác nhận cạnh tranh được kiểm tra phiên bản; nhập/xuất và xóa dùng chung khóa dòng nguyên liệu.
- Trigger bảo vệ header và chi tiết đã xác nhận. Đơn vị của nguyên liệu đã có phiếu kiểm kê xác nhận được giữ cố định như nguyên liệu đã có giao dịch nhập/xuất.
- Bản ghi điều chỉnh tăng/giảm nằm trong phiếu kiểm kê đã xác nhận; không ghi nhận hai lần qua nhập/xuất thường.

## Áp dụng patch và triển khai

Patch này là bản bổ sung, áp dụng trên nhánh đã có `RestoHub_Inventory_Controls_935c018.patch` và `RestoHub_Inventory_Review_Fixes.patch`. Không cần áp lại hai patch đó nếu đã có mã tương ứng.

Dừng app, đặt patch vào thư mục gốc, chạy:

```powershell
git apply --check RestoHub_Stock_Counts.patch
git apply RestoHub_Stock_Counts.patch
node --env-file=.env scripts/migrate.mjs
npm run dev
```

Trên Render/Supabase, chạy migration trên đúng DATABASE_URL trước backend mới, rồi triển khai frontend. Không thêm biến môi trường, không thay bucket ảnh hoặc chạy seed để điều chỉnh tồn. `npm run demo` tự chạy tất cả migration vào CSDL trong bộ nhớ.

Nếu có migration `007_*` khác đã vào nhánh chung, đổi migration mới này sang số kế tiếp và cập nhật tham chiếu test/tài liệu trước khi áp dụng. Giữ nguyên migration đã chạy.

## Lưu ý khi merge

- Nhánh tính năng hiện có `005_ingredient_soft_delete.sql`, `006_ingredient_active_code_unique.sql`, `007_stock_counts.sql`. Đồng bộ `main` và kiểm tra các số thứ tự 005–007 có bị nhánh khác sử dụng trước khi merge.
- Chỉ đổi số/tên file chưa được áp dụng, đồng thời cập nhật tham chiếu trong test/tài liệu và giữ đúng thứ tự phụ thuộc. Không đổi tên hoặc sửa nội dung migration đã chạy rồi chạy lại như migration mới. Nếu các môi trường có lịch sử migration khác nhau, cần đối chiếu schema thực tế trước khi ghép.
- Bản sửa giao diện review không thêm hoặc thay đổi migration.
- `.github/workflows/ci.yml` đã cấu hình PostgreSQL 16, Node.js 24, `npm ci --include=dev`, `npm run check`, `npm run build`, `npm run db:migrate` và `npm test` với `TEST_DATABASE_URL`. Chờ kết quả xanh trên đúng commit PR sau khi ghép nhánh; kết quả cục bộ không thay cho CI.

## Kiểm chứng

- `tests/stock-counts.test.ts`: phân quyền, validation, phiếu một phần, idempotency, quyền sửa nháp, chốt tăng/giảm, bất biến lịch sử, cạnh tranh, rollback, snapshot đã đổi, nhập/xuất có số ròng bằng 0, nâng cấp từ 001–006.
- `tests/stock-counts-ui.test.ts`: Bếp lập/Quản lý xác nhận, loại dòng trống, giữ form khi lỗi, retry giữ UUID, xem tồn/lịch sử ở Bếp, cảnh báo stale và nhập lại số thực đếm của dòng thay đổi.

| Kiểm tra | Kết quả cục bộ |
|---|---|
| `npm run check` | Đạt |
| `npm run build` | Đạt |
| Toàn bộ test với `node --import tsx --test --test-concurrency=2 tests/*.test.ts` | 110/110 đạt |
| Test API/UI kiểm kê sau kiểm tra cuối | 9/9 đạt |
| Chromium headless: Quản lý 1440×900, Bếp 1024×768 | Lập nháp, xác nhận, đồng bộ tồn, từ chối dữ liệu cũ và lấy tồn mới/kiểm đếm lại đạt |

Không chạy lại `npm test` với mức song song mặc định trong bản này: lần chạy ở bản Kho trước có hai tiến trình bị dừng trong môi trường kiểm tra. Kết quả 110/110 dùng đúng lệnh giới hạn hai tiến trình ở trên. CI PostgreSQL 16 và Chrome/Edge bản cài chính thức cần xác nhận trên PR.

Ảnh minh chứng trong `docs/evidence/stock-counts/`:

- [Bếp lập phiếu nháp 1024×768](evidence/stock-counts/chef-count-dialog-1024.png)
- [Quản lý xác nhận và xem lịch sử 1440×900](evidence/stock-counts/manager-confirmed-count-1440.png)
- [Bếp nhận số tồn chính xác sau xác nhận](evidence/stock-counts/chef-updated-stock-1024.png)
- [Giữ form và báo tồn thay đổi trong lúc kiểm kê](evidence/stock-counts/manager-stale-count-1440.png)

## Bản sửa review giao diện

Patch `RestoHub_Stock_Counts_UI_Review_Fixes.patch` áp dụng sau `RestoHub_Stock_Counts.patch` trên nhánh đã có chức năng kiểm kê. Chỉ sửa hiển thị dòng đã xóa, hướng dẫn/khóa xác nhận thiếu lý do, kiểm thử và tài liệu; không cần chạy thêm migration.

```powershell
git apply --check RestoHub_Stock_Counts_UI_Review_Fixes.patch
git apply RestoHub_Stock_Counts_UI_Review_Fixes.patch
npm run dev
```

Kết quả riêng của bản sửa review:

- `npm run check`, `npm run build`: đạt.
- `node --import tsx --test --test-concurrency=2 tests/stock-counts.test.ts tests/stock-counts-ui.test.ts`: 11/11 đạt, gồm hai test mới cho dòng đã xóa và kiểm tra lý do trước xác nhận.
- Chromium headless ở Quản lý 1440×900 và Bếp 1024×768: hướng dẫn/khóa xác nhận khi thiếu lý do, ẩn dòng đã xóa khi làm mới tồn, giữ dòng đã đếm và mở lại xác nhận khi thêm ghi chú: đạt.
- Chưa chạy lại toàn bộ suite hoặc xác nhận CI PostgreSQL 16 cho bản sửa này. Bảng 110/110 ở trên là kết quả của bản kiểm kê ban đầu.
