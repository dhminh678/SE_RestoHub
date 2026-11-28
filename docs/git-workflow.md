# Quy trình Git của nhóm RestoHub

Nhóm dùng một nhánh tích hợp là `main`. Mỗi thay đổi bắt đầu từ một GitHub Issue, được thực hiện trên nhánh ngắn hạn và đưa vào `main` qua pull request (PR). Quy trình áp dụng cho mã nguồn, migration PostgreSQL và tài liệu.

## 1. Tạo issue và đặt tên nhánh

Dùng [mẫu issue ở mục 6](#6-mẫu-issue-và-pull-request) để ghi mục tiêu, điều kiện nghiệm thu và người phụ trách. Nếu một issue cần nhiều PR, mô tả phần việc của từng PR trong issue để cả nhóm nắm được tiến độ.

| Loại thay đổi | Tên nhánh | Ví dụ commit |
|---|---|---|
| Tính năng | `feat/12-order-status` | `feat(order): update dish status` |
| Sửa lỗi | `fix/24-duplicate-checkout` | `fix(checkout): prevent duplicate payments` |
| Cấu trúc cơ sở dữ liệu | `feat/31-reservation-index` | `feat(db): add a reservation lookup index` |
| Kiểm thử | `test/35-stock-rollback` | `test(stock): verify rollback when stock is insufficient` |
| Tài liệu | `docs/38-git-workflow` | `docs: document the team Git workflow` |

Các số issue trong bảng là ví dụ. Dùng số issue thực tế khi tạo nhánh. Mỗi commit nên ghi một thay đổi có thể mô tả rõ.

**Quy ước thông điệp commit.** Viết tiêu đề và phần mô tả commit (nếu có) bằng tiếng Anh. Dùng dạng `<type>(<scope>): <summary>` hoặc `<type>: <summary>` nếu thay đổi có phạm vi chung. Viết phần tóm tắt ngắn gọn, bắt đầu bằng động từ nguyên mẫu như `add`, `update`, `fix` hoặc `remove`. Có thể dùng các phạm vi như `web`, `api`, `db` và `order`.

## 2. Tạo nhánh và đẩy thay đổi

Ví dụ cho issue #12, chạy từ thư mục gốc RestoHub:

```bash
git switch main
git pull --ff-only origin main
git switch -c feat/12-order-status
```

Sau khi sửa mã, chạy các kiểm tra phù hợp. Nếu máy chưa cài dependency hoặc lockfile vừa thay đổi, chạy `npm ci --include=dev` trước. Repo dùng Node.js 24.

```bash
npm run check
npm run build
npm test
```

Kiểm tra diff, chọn đúng các tệp thuộc issue, rồi commit và push:

```bash
git status --short
git diff
git add <duong-dan-tep-da-sua>
git diff --cached
git commit -m "feat(order): update dish status"
git push -u origin feat/12-order-status
```

Thay `<duong-dan-tep-da-sua>` bằng đường dẫn thực tế. Dùng `.env.example` nếu bổ sung biến môi trường. Giữ `.env`, khóa bí mật, token và dữ liệu khách hàng ngoài commit. Khi đổi dependency, commit `package.json` cùng `package-lock.json`.

## 3. Mở và review pull request

Mở PR vào `main` và điền [mẫu pull request ở mục 6](#mẫu-pull-request). Dùng `Closes #12` nếu PR hoàn thành toàn bộ issue. Dùng `Refs #12` khi PR chỉ giải quyết một phần và issue còn việc.

```markdown
Refs #12

## Thay đổi

- Cập nhật trạng thái món từ màn hình bếp.
- Đồng bộ trạng thái món về màn hình phục vụ.

## Kiểm thử

- [ ] npm run check
- [ ] npm run build
- [ ] npm test
- [ ] Thử cập nhật một món từ Bếp và kiểm tra màn hình Phục vụ.

## Cấu hình và migration

- Ghi tên migration, biến môi trường hoặc bước triển khai phát sinh, nếu có.
```

Nhóm thống nhất đưa PR vào `main` sau khi:

- CI xanh. Workflow hiện tại chạy kiểm tra kiểu, build, migration và kiểm thử tích hợp trên PostgreSQL 16.
- Có ít nhất một thành viên khác review và chấp thuận. Tác giả xử lý các góp ý cần thiết và cập nhật kết quả kiểm thử.
- PR ghi rõ ảnh hưởng đến API, cơ sở dữ liệu hoặc cấu hình triển khai. Với thay đổi UI, bổ sung ảnh hoặc mô tả thao tác mà reviewer có thể làm lại.

Với PostgreSQL, tạo migration có số thứ tự tiếp theo trong `db/migrations/`. Trao đổi với nhóm nếu hai nhánh đang tạo migration cùng số. Migration đã chạy trên môi trường chung được sửa bằng migration mới.

## 4. Đồng bộ và xử lý xung đột

Khi PR xung đột với `main`, cập nhật nhánh đang làm bằng các lệnh sau:

```bash
git switch feat/12-order-status
git fetch origin
git merge origin/main
```

Nếu có xung đột, mở các tệp Git báo, giữ đúng phần thay đổi cần thiết của hai nhánh rồi stage các tệp đã xử lý. Chạy lại kiểm tra trước khi đẩy kết quả.

```bash
git status
git add <duong-dan-tep-da-giai-xung-dot>
git merge --continue
npm run check
npm test
git push
```

## 5. Gộp PR và hoàn tác

Sau khi review và CI đạt, dùng **Squash and merge** để mỗi PR tương ứng một commit trên `main`. Trước khi xác nhận gộp, kiểm tra tiêu đề và phần mô tả của commit squash theo quy ước tiếng Anh ở mục 1. Có thể xóa nhánh trên GitHub sau khi merge. Đồng bộ bản local bằng:

```bash
git switch main
git pull --ff-only origin main
```

Nếu thay đổi đã merge gây lỗi, tạo PR hoàn tác commit đó. Có thể dùng nút **Revert** trên GitHub khi khả dụng. Nếu migration đã chạy, đánh giá ảnh hưởng dữ liệu và đưa phương án sửa schema hoặc phục hồi dữ liệu vào PR.

## 6. Mẫu issue và pull request

Chép nội dung bên trong từng khối Markdown vào đường dẫn tương ứng tính từ gốc repo. Sau khi các tệp có mặt trên nhánh mặc định `main`, GitHub sẽ hiển thị hai mẫu khi tạo issue và điền sẵn mẫu khi mở pull request. [Tài liệu GitHub về mẫu issue và pull request](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/about-issue-and-pull-request-templates)

| Tệp | Dùng khi |
|---|---|
| `.github/ISSUE_TEMPLATE/feature_request.md` | Đề xuất tính năng hoặc cải tiến workflow. |
| `.github/ISSUE_TEMPLATE/bug_report.md` | Báo lỗi cần tái hiện và xác minh. |
| `.github/pull_request_template.md` | Mở PR để review và đưa thay đổi vào `main`. |

### Mẫu issue tính năng

**Tệp** `.github/ISSUE_TEMPLATE/feature_request.md`

```markdown
---
name: "Tính năng hoặc cải tiến"
about: "Mô tả nhu cầu, phạm vi và điều kiện nghiệm thu"
title: "[Tính năng] "
---

## Mục tiêu

<!-- Ai cần thay đổi này và muốn đạt kết quả gì? Ví dụ: nhân viên bếp cần cập nhật món đã hoàn thành. -->

## Phạm vi

<!-- Ghi màn hình, API hoặc dữ liệu cần thay đổi. Liên kết mục thiết kế hoặc issue phụ thuộc nếu có. -->

## Tiêu chí nghiệm thu

- [ ] <!-- Hành vi có thể kiểm tra khi thao tác thành công. -->
- [ ] <!-- Điều kiện lỗi, phân quyền hoặc trường hợp biên cần kiểm tra, nếu có. -->

## Người phụ trách

<!-- Gán thành viên trong mục Assignees khi đã phân công. -->
```

### Mẫu issue báo lỗi

**Tệp** `.github/ISSUE_TEMPLATE/bug_report.md`

```markdown
---
name: "Báo lỗi"
about: "Ghi lại cách tái hiện và ảnh hưởng của lỗi"
title: "[Lỗi] "
---

## Hiện tượng và ảnh hưởng

<!-- Lỗi xảy ra ở màn hình hoặc API nào? Vai trò nào bị ảnh hưởng? -->

## Môi trường

<!-- Ghi nhánh hoặc commit, môi trường local/demo và phiên bản trình duyệt, Node.js hoặc PostgreSQL nếu liên quan. -->

## Các bước tái hiện

1. <!-- Ghi điều kiện ban đầu hoặc dữ liệu mẫu. -->
2. <!-- Ghi thao tác gây lỗi. -->

## Kết quả thực tế

<!-- Ghi nội dung lỗi hoặc đính kèm ảnh/log đã loại thông tin nhạy cảm và dữ liệu khách hàng. -->

## Kết quả mong đợi

<!-- Ghi hành vi dùng để xác minh sau khi sửa. -->
```

### Mẫu pull request

**Tệp** `.github/pull_request_template.md`

```markdown
## Issue liên quan

<!-- Điền Closes #12 nếu PR hoàn thành issue. Dùng Refs #12 nếu issue còn việc. Thay 12 bằng số issue thực tế. -->

## Thay đổi

<!-- Tóm tắt kết quả của PR. Nêu ảnh hưởng đến giao diện, API hoặc dữ liệu nếu có. -->

## Kiểm thử

- [ ] `npm run check`
- [ ] `npm run build`
- [ ] `npm test`

<!-- Chỉ đánh dấu các lệnh đã chạy thành công. Ghi lý do nếu bỏ qua. Với thay đổi UI hoặc luồng nghiệp vụ, ghi bước kiểm tra thủ công, vai trò và kết quả. -->

## Migration và cấu hình

<!-- Nếu có, ghi tên migration, biến trong .env.example và thứ tự triển khai. Nêu cách kiểm tra migration hoặc ảnh hưởng đến dữ liệu cũ. -->

## Lưu ý cho reviewer

<!-- Ghi tệp cần xem kỹ, phụ thuộc, ảnh chụp màn hình hoặc quyết định cần góp ý, nếu có. -->
```
