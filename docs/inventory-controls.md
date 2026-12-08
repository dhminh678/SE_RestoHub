# Kho và nguyên liệu

## Phạm vi

Quản lý mở hộp thoại khi thêm hoặc sửa nguyên liệu; hỗ trợ Tab, Escape và trả tiêu điểm về nút mở sau khi đóng. Khi lưu thất bại, hộp thoại giữ nội dung và ảnh đã chọn. Tải/thay/gỡ ảnh vẫn dùng `/api/ingredient-images`, cùng bucket Supabase theo thư mục `ingredients/` như trước.

Quản lý và Bếp dùng chung giao diện tồn kho, lịch sử và biểu mẫu xuất. Bếp còn có biểu mẫu xuất nhanh tại KDS. Số tồn, ngưỡng hiển thị, chênh lệch kiểm kê và số lượng trong lịch sử dùng tối thiểu một, tối đa ba chữ số thập phân theo `vi-VN`: `12,0`, `3,5`, `1,234`, `0,005`. Số lẻ nhỏ không còn bị hiển thị thành `0,0`. CSDL/API và các ô nhập số lượng vẫn hỗ trợ ba chữ số thập phân, không thay đổi số lượng đã lưu.

Biểu mẫu món ăn và nguyên liệu dùng chung `ModalDialog` trong `ui.tsx`; mỗi biểu mẫu chọn trường nhận focus ban đầu. Modal dùng cơ chế focus/trap của `<dialog>` gốc, khóa cuộn, chặn Escape khi đang xử lý và trả focus về nút mở khi đóng.

Không còn cột đơn giá, chỉ tiêu giá trị tồn kho hoặc ô nhập đơn giá trên phiếu nhập/xuất. Quyền nhập kho thuộc Quản lý; quyền xuất kho thuộc Quản lý và Bếp.

## Đơn vị tính

| Mã lưu | Lựa chọn hiển thị |
|---|---|
| `kg` | kg – Gạo, thịt, rau củ, hải sản |
| `g` | g – Muối, tiêu, bột, gia vị, ớt |
| `chai` | chai – Nước mắm, dầu ăn |
| `l` | l – Sữa, nước sốt |
| `vỉ` | vỉ – Trứng |
| `bịch` | bịch – Cá viên, xúc xích, nấm, rong biển, chả cá, tokbokki |

Người dùng phải chọn đơn vị; không suy ra từ tên. API tạo mới hoặc thay đổi đơn vị chỉ chấp nhận sáu mã trên. Khi nguyên liệu đã có giao dịch, đơn vị bị khóa như trước. Đơn vị tự do trong dữ liệu cũ không bị chuyển đổi: biểu mẫu sửa có lựa chọn giữ nguyên đơn vị cũ, API cho phép giữ nguyên khi sửa thông tin khác. Không thể dùng ngoại lệ này để tạo mới hoặc đổi sang một đơn vị ngoài danh sách.

## Xóa nguyên liệu

`DELETE /api/ingredients/:id` chỉ dành cho `MANAGER`.

- Có xác nhận hiển thị tên trước khi gửi yêu cầu; hủy xác nhận không ghi dữ liệu.
- Nguyên liệu phải có số tồn **chính xác bằng 0**, không so sánh theo số đã làm tròn trên giao diện. Nếu còn tồn, API trả `409`, yêu cầu xuất hết trước.
- Xóa mềm bằng `deleted_at`, chỉ yêu cầu mã duy nhất giữa các nguyên liệu chưa xóa và giữ toàn bộ tham chiếu lịch sử, không xóa ảnh khỏi Storage ngay.
- Sau khi xóa mềm có thể tạo nguyên liệu mới dùng lại mã đó; bản ghi mới có ID riêng. Lịch sử và retry phiếu cũ vẫn tham chiếu ID cũ, không chuyển sang nguyên liệu mới. Mã đang dùng vẫn bị chặn trùng kể cả khi hai người tạo cùng lúc.
- Gửi lại DELETE trả `204`, không thay đổi mốc xóa ban đầu. ID chưa từng tồn tại trả `404`.
- `/ingredients` loại nguyên liệu đã xóa ở cả Quản lý, Kho bếp và KDS; PATCH nguyên liệu đã xóa trả `404`.
- Phiếu mới có nguyên liệu đã xóa trả `409`; toàn bộ phiếu được rollback. Khóa dòng nguyên liệu dùng chung với luồng nhập/xuất và đổi đơn vị để tránh xóa đồng thời tạo tồn ẩn.
- Phiếu đang soạn giữ các dòng và thông tin đã nhập, báo nguyên liệu đã xóa và khóa nút ghi nhận cho tới khi bỏ dòng hoặc chọn lại.
- Retry phiếu đã ghi nhận với cùng `request_id` và cùng payload vẫn trả bản ghi cũ, không trừ/cộng tồn lần nữa, kể cả khi nguyên liệu đã xóa.

## Hợp đồng phiếu và đồng bộ

`POST /api/stock-receipts` nhận `request_id`, `supplier_name`, `note` tùy chọn và `items: [{ingredient_id, quantity}]`. Không cần `unit_cost`. Backend ghi `0` vào cột giá cũ để giữ tương thích schema; client cũ gửi giá vẫn được kiểm tra và xử lý như trước. Không ghi đè giá lịch sử. Retry phải giữ payload gốc, gồm giá nếu lần đầu có gửi.

`GET /api/stock-receipts` và `GET /api/stock-issues` bổ sung `ingredient_name`, `unit` vào từng dòng, không trả `unit_cost`. JOIN vẫn lấy thông tin nguyên liệu đã xóa, nên lịch sử không bị thay tên bằng ID khi nguyên liệu biến mất khỏi danh sách hoạt động.

API phát `INVENTORY_UPDATED_EVENT` cho `MANAGER` và `CHEF` sau commit khi tạo/sửa/xóa nguyên liệu hoặc ghi nhận phiếu mới. Payload là `{ingredient_id, deleted?}` hoặc `{movement_id, kind: 'RECEIPT' | 'ISSUE'}`. Gửi lặp DELETE/phiếu không phát lại. Workspace tải lại dữ liệu, giữ trạng thái phiếu đang soạn; listener được dọn khi unmount. Kết nối lại và polling 30 giây tiếp tục tải dữ liệu như trước.

## Sau khi merge

1. Kiểm tra số thứ tự migration: patch dựa trên `main` tại `935c018`, gồm `005_ingredient_soft_delete.sql` và `006_ingredient_active_code_unique.sql`. Bản sửa review thêm `006`, giữ nguyên `005` để hỗ trợ CSDL đã chạy bản trước. Nếu có migration mới vào main trước, đổi sang số kế tiếp và cập nhật test nâng cấp/tài liệu trước khi merge; không sửa migration đã chạy trên môi trường chung.
2. Cài dependency bằng `npm ci --include=dev` nếu cần; dừng API cũ rồi chạy migration trên đúng CSDL:

   ```powershell
   node --env-file=.env scripts/migrate.mjs
   ```

3. Khởi động API mới, sau đó triển khai frontend cùng thay đổi API. Local: `npm run dev`. Demo trong bộ nhớ: `npm run demo` tự chạy tất cả migration.
4. Trên môi trường Render/Supabase, chạy migration với `DATABASE_URL` của môi trường đó trước backend mới. Không chạy lại seed để khôi phục các nguyên liệu vừa xóa.
5. Kiểm tra hai phiên Quản lý/Bếp: thêm nguyên liệu có ảnh, nhập kho không giá, xuất hết, xóa rồi kiểm tra lịch sử; một phiên Bếp đang soạn phiếu phải thấy cảnh báo khi nguyên liệu bị xóa.

Không thêm biến môi trường, không thay bucket ảnh. Migration không chuyển đơn vị, làm tròn dữ liệu hoặc xóa giá lịch sử.

## Kiểm thử

- `tests/inventory-controls.test.ts`: sáu đơn vị, tương thích dữ liệu cũ, event sau commit, quyền xóa, tồn khác 0, DELETE lặp, lịch sử, phiếu không giá, rollback, retry sau xóa, race nhập/xóa, tái sử dụng mã, chặn mã trùng đang hoạt động, tạo đồng thời và nâng cấp từ 001–005.
- `tests/inventory-ui.test.ts`: giữ kiểm thử tải/thay/gỡ ảnh; bổ sung hộp thoại, dropdown, hiển thị chính xác phần lẻ nhỏ, xác nhận/hủy xóa, phiếu không gửi giá và đồng bộ Bếp khi Quản lý cập nhật/xóa nguyên liệu.
- `tests/inventory.test.ts`: tiếp tục kiểm tra nhập/xuất nguyên tử, khóa đơn vị, idempotency và lưu trữ ảnh.

Kết quả thực thi được ghi trong phần bàn giao patch; CI GitHub và PostgreSQL 16 cần chạy lại trên PR.

### Kết quả kiểm tra cục bộ

| Kiểm tra bản sửa review | Kết quả |
|---|---|
| `npm run check` | Đạt |
| `npm run build` | Đạt |
| Bộ test kho và modal liên quan | 12/12 đạt |
| `node --import tsx --test --test-concurrency=2 tests/*.test.ts` | 101/101 đạt |
| Chromium headless, Quản lý 1440×900 và Bếp 1024×768 | Tồn `0,005`, lịch sử, tạo lại mã và focus/Escape của modal món/nguyên liệu đạt |

Bản sửa không chạy lại `npm test` với mức song song mặc định. Lần chạy mặc định ở bản trước có hai tiến trình bị dừng; không ghi lần chạy đó là đạt.

CI PostgreSQL 16 và Chrome/Edge bản cài chính thức chưa được xác nhận trong phiên làm việc này.

Ảnh minh chứng:

- [Hộp thoại Quản lý 1440×900](evidence/inventory-controls/manager-dialog-1440.png)
- [Kho bếp 1024×768](evidence/inventory-controls/kitchen-stock-1024.png)

- [Bản sửa review: Kho bếp hiển thị tồn nhỏ 0,005](evidence/inventory-controls/kitchen-fractional-stock-1024.png)

## Phiếu kiểm kê

Phần đối chiếu thực đếm tạm trước đây đã được thay bằng phiếu nháp, xác nhận điều chỉnh và lịch sử dùng chung Quản lý/Bếp. Chi tiết nghiệp vụ, API và migration `007_stock_counts.sql` tại [stock-counts.md](stock-counts.md).
