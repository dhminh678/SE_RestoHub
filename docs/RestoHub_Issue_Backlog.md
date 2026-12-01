# Backlog hoàn thiện RestoHub

Bản hiện tại chạy được trên máy local. Frontend đã có màn hình cho Quản lý, Phục vụ, Bếp và Thu ngân. API đăng nhập và Socket.IO đã được kiểm tra qua cổng frontend với PostgreSQL 16. Backlog dưới đây tập trung vào phần cần nghiệm thu trên trình duyệt, các tính năng còn thiếu và công việc chuẩn bị bản demo.

Các mã RH-01 đến RH-15 dùng để tham chiếu trong tài liệu. Khi tạo GitHub Issue, dùng số issue do GitHub cấp để đặt tên nhánh và liên kết pull request theo `docs/git-workflow.md`. Tiêu đề issue có thể giữ tiếng Việt. Thông điệp commit theo quy ước tiếng Anh của nhóm.

| Ưu tiên | Ý nghĩa | Issue |
|---|---|---|
| P0 | Ưu tiên cho bản demo và luồng chính | RH-01, RH-02, RH-03 |
| P1 | Hoàn thiện và kiểm chứng theo thiết kế | RH-04 đến RH-11 và RH-13 đến RH-15 |
| P2 | Mở rộng khi có nhu cầu triển khai nhiều tiến trình API | RH-12 |

## RH-01 Kiểm tra chạy dự án từ bản clone sạch và xác nhận template trên GitHub

**P0 · Repo và môi trường phát triển**

Thử theo README trên một máy của thành viên từ bản clone sạch của nhánh `main` (các cấu hình TypeScript, workflow CI và template `.github/` đã có sẵn trên repo).

- [ ] Trên Node.js 24, clone repo, cài dependency, cấu hình `.env`, khởi động PostgreSQL 16, chạy migration và nạp dữ liệu demo theo README. Frontend và API khởi động được.
- [ ] `npm run check`, `npm run build` và `npm test` chạy qua. Workflow CI (`.github/workflows/ci.yml`) chạy xanh khi mở PR.
- [ ] Xác nhận trên GitHub hiển thị đúng hai mẫu issue (`.github/ISSUE_TEMPLATE/`) và tự điền mẫu PR (`.github/pull_request_template.md`). `.env` và mật khẩu demo do người chạy tự đặt không nằm trong commit.

## RH-02 Nghiệm thu luồng chính trên trình duyệt

**P0 · Kiểm thử · UC01, UC03–UC06**  
Phụ thuộc RH-01.

Dùng các phiên trình duyệt riêng để thử bốn vai trò với cùng cơ sở dữ liệu. Ghi rõ bước tái hiện và mở issue báo lỗi cho các trường hợp không đạt.

- [ ] Phục vụ đặt bàn, kiểm tra lịch trùng, xếp khách và gửi món. Bếp nhận món, cập nhật trạng thái và Phục vụ nhìn thấy thay đổi.
- [ ] Thử sửa hoặc hủy món đã gửi sau khi xác nhận với bếp (`FR-ORDER-02`). Kiểm tra màn hình bếp cập nhật đúng và hóa đơn không tính món đã hủy.
- [ ] Thu ngân xem trước hóa đơn, áp dụng giảm giá, xác nhận thanh toán, rồi mở lại hóa đơn để đối chiếu. Thử gửi lại để xác nhận cùng một lượt chỉ có một hóa đơn.
- [ ] Sau thanh toán, bàn chuyển sang chờ dọn. Phục vụ xác nhận đã dọn xong để đưa bàn về trống.
- [ ] Lưu kết quả kiểm thử theo từng bước, gồm vai trò, dữ liệu mẫu và ảnh hoặc log đã loại dữ liệu nhạy cảm nếu có lỗi.

## RH-03 Triển khai môi trường demo

**P0 · Triển khai**  
Phụ thuộc RH-01. Có thể triển khai song song với RH-02, rồi chạy lại luồng RH-02 trên môi trường demo.

- [ ] Frontend Vercel, API Render và PostgreSQL Supabase kết nối được. Cấu hình biến môi trường, chạy migration và tạo tài khoản demo riêng.
- [ ] Link demo mở được. Đăng nhập, đọc dữ liệu và cập nhật món theo thời gian thực hoạt động qua HTTPS và WSS.
- [ ] Ghi cách chạy lại migration, tạo tài khoản quản lý và xem log lỗi vào tài liệu bàn giao. Chia sẻ thông tin đăng nhập demo nội bộ.

## RH-04 Hoàn thiện giao diện theo Figma và thiết bị mục tiêu

**P1 · Frontend · NFR-05**

Đối chiếu từng màn hình với sáu bản mẫu trong mục 5.2 của tài liệu phân tích. Khi review, đặt ảnh Figma và ảnh web cùng kích thước cạnh nhau để so bố cục, điều hướng, nhận diện thương hiệu và trạng thái chính. Dùng cả dữ liệu mẫu dễ so sánh và dữ liệu API thực.

| Bản mẫu | Nội dung cần đối chiếu khi nghiệm thu |
|---|---|
| Đăng nhập và chọn vai trò | Bốn lựa chọn vai trò, giao diện đăng nhập và điều hướng. Vai trò và quyền thực tế lấy từ tài khoản đã xác thực trên API. |
| Tổng quan và thực đơn | Thanh điều hướng Quản lý, bộ lọc kỳ, thẻ thống kê, biểu đồ doanh thu và danh sách món bán chạy. Kiểm tra danh sách món theo nhóm và thao tác thêm/sửa/ngừng phục vụ. Với chỉ số giá trị trung bình hóa đơn trong bản mẫu, đối chiếu công thức trên dữ liệu đã thanh toán. |
| Kho Quản lý | Các khu vực tồn kho, phiếu nhập và phiếu xuất, tìm nguyên liệu, bảng tồn và cảnh báo. Đối chiếu các chỉ số hiển thị với dữ liệu thực hoặc ghi rõ nếu nhóm điều chỉnh chỉ số so với mẫu. |
| Sơ đồ bàn và gọi món | Lưới và bộ lọc trạng thái bàn, điều hướng trên điện thoại, chọn món theo nhóm, tăng/giảm số lượng, ghi chú và gửi bếp. |
| KDS và kho Bếp | Ba nhóm trạng thái món, thứ tự nhận, trạng thái kết nối, số lượng và ghi chú. Kiểm tra lối vào phiếu xuất kho. Bộ đếm và âm báo thuộc RH-07. |
| POS và tra cứu hóa đơn | Danh sách bàn, chi tiết tiền món, giảm giá, phương thức thanh toán, tiền thối, xác nhận, in và tra cứu. Dữ liệu hóa đơn lấy từ API. |

- [ ] Trên desktop, Quản lý và Thu ngân đọc được các bảng, bộ lọc và hóa đơn. Trên tablet, Bếp đọc được món, số lượng, ghi chú và trạng thái.
- [ ] Trên điện thoại, Phục vụ đặt bàn, thêm món và gửi bếp mà nút chính không bị khuất.
- [ ] Các màn hình chính có trạng thái đang tải, rỗng và lỗi dễ hiểu. Thử ít nhất các kích thước tham chiếu 1440×900, 1024×768 và 390×844.
- [ ] Lưu ảnh đối chiếu cho cả sáu bản mẫu, thử thao tác chính của từng màn hình. Ghi rõ từng điểm khác biệt còn lại và quyết định sửa hoặc chấp nhận của nhóm.

## RH-05 Tải lên và nén ảnh món ăn

**P1 · Frontend và Backend · UC02**

Thêm thao tác chọn ảnh trên màn hình tạo hoặc sửa món. Bản hiện tại nhận URL ảnh.

- [ ] Quản lý chọn ảnh, xem trước, lưu món và xem được ảnh sau khi tải lại trang.
- [ ] Ảnh sau xử lý không vượt 2 MB. Tệp sai định dạng hoặc lỗi tải lên có thông báo rõ, và thao tác thất bại giữ nguyên ảnh cũ.
- [ ] Ảnh được lưu ở nơi lưu trữ bền vững trên môi trường demo (như Supabase Storage hoặc dịch vụ ngoài, không phụ thuộc ổ đĩa tạm của Render) và vẫn hiển thị sau khi khởi động lại dịch vụ API.
- [ ] Kiểm tra quyền tải lên, trường hợp chỉnh sửa món đã có URL ảnh từ bản cũ và quy tắc `FR-MENU-01`: món chuyển sang tạm ngưng không chọn được khi lập phiếu gọi món mới nhưng vẫn giữ nguyên tên và đơn giá đã chốt trong lịch sử hóa đơn cũ.

## RH-06 Quản lý mã giảm giá trên giao diện

**P1 · Frontend và Backend · UC06**

Tận dụng API tạo mã hiện có. Thêm màn hình để Quản lý xem danh sách và tạo mã. Bổ sung API đọc danh sách nếu cần cho màn hình.

- [ ] Quản lý xem được mã, loại giảm, giá trị, thời hạn và mức tiền hàng tối thiểu. Có thể tạo mã giảm theo số tiền hoặc phần trăm.
- [ ] Thu ngân dùng được mã vừa tạo. Mã hết hạn, sai mã hoặc chưa đạt điều kiện hiển thị lý do từ chối.
- [ ] Người dùng khác vai trò Quản lý không thể tạo mã. Hóa đơn đã thanh toán giữ nguyên số tiền đã ghi nhận.

## RH-07 Hoàn thiện thông báo và thời gian chờ trên màn hình bếp

**P1 · Frontend và Backend · UC05, NFR-02**

Bổ sung bộ đếm theo thời điểm nhận món và tín hiệu báo đơn mới cho màn hình bếp (KDS).

- [ ] Món mới vào đúng thứ tự FIFO. Thẻ hiển thị thời gian chờ, số bàn, số lượng và ghi chú.
- [ ] Khi đã bật âm báo, một đơn mới chỉ phát một lần. Khi danh sách dài, màn hình đưa đơn mới vào vùng nhìn.
- [ ] Sau khi mất mạng và kết nối lại, KDS tải đúng các món chưa hoàn thành mà không xuất hiện thẻ trùng. Phục vụ thấy được trạng thái món sau khi bếp cập nhật.

## RH-08 Bổ sung thống kê giờ cao điểm

**P1 · Frontend và Backend · UC08**

Thống kê lưu lượng dựa trên số lượt phục vụ theo giờ Việt Nam trong khoảng ngày đã chọn. Ghi rõ đơn vị là lượt phục vụ.

- [ ] Quản lý chọn khoảng ngày và xem số lượt theo giờ, kể cả giờ có giá trị 0.
- [ ] Biểu đồ và bảng khớp nhau với bộ dữ liệu đã biết giờ mở lượt. Kỳ rỗng hiển thị giá trị 0 hoặc thông báo không có dữ liệu.
- [ ] Khoảng ngày sai hoặc vượt giới hạn báo cáo được xử lý rõ ràng.

## RH-09 Xuất báo cáo Excel và PDF

**P1 · Frontend và Backend · UC08**  
Có thể làm sau RH-08 để thống nhất dữ liệu báo cáo.

- [ ] Quản lý tải được tệp `.xlsx` và `.pdf` theo bộ lọc đang chọn.
- [ ] Kỳ báo cáo, tổng doanh thu, số hóa đơn đã thanh toán và số liệu chi tiết trong tệp khớp với dashboard. Các nhãn tiếng Việt hiển thị đúng.
- [ ] Vai trò khác bị từ chối khi truy cập chức năng xuất. Kỳ rỗng được xử lý rõ ràng.

## RH-10 Kiểm tra in hóa đơn trên máy POS

**P1 · Frontend và kiểm thử thiết bị · UC06**  
Chốt sớm phạm vi in hóa đơn cho buổi bảo vệ: nếu nhóm không có máy in nhiệt POS thật, thống nhất phương án in qua trình duyệt kèm bản xem trước hóa đơn chuẩn khổ in và ghi nhận điều chỉnh phạm vi trong RH-13.

- [ ] In được hóa đơn trên thiết bị mục tiêu hoặc qua bản xem trước in của trình duyệt (theo phạm vi đã chốt). Số bàn, món, giảm giá, tổng tiền và thời gian thanh toán khớp với hóa đơn đã lưu.
- [ ] Khi mất kết nối, hủy hộp thoại in hoặc hết giấy, hóa đơn vẫn ở trạng thái đã thanh toán. Thu ngân mở lại và in lại được mà không tạo hóa đơn mới.
- [ ] Ghi rõ phương án in đã chốt (model máy in, khổ giấy nếu có thiết bị; hoặc kết quả kiểm tra bản xem trước in qua trình duyệt và đồng bộ ghi chú phạm vi vào RH-13).

## RH-11 Nghiệm thu kho, phân quyền và các chỉ tiêu phi chức năng

**P1 · Kiểm thử · UC01, UC07, NFR-01 đến NFR-06**  
Đo HTTP và Socket.IO trên môi trường RH-03. Dùng kết quả RH-04 cho phần responsive.

- [ ] Quản lý nhập kho, Bếp xuất kho, tồn thay đổi đúng. Khi một dòng xuất vượt tồn, cả phiếu bị hoàn tác. Thu ngân không truy cập được tác vụ kho.
- [ ] Kiểm tra thêm/sửa danh mục nguyên liệu (`FR-INV-01`) và tra cứu, đối chiếu kiểm kê tồn kho (`FR-INV-04`); nếu nhóm cắt phần kiểm kê khỏi phạm vi bản nộp, ghi nhận điều chỉnh vào RH-13.
- [ ] Kiểm tra quyền của bốn vai trò, quản lý tài khoản nhân viên (`FR-AUTH-02`: tạo, sửa, khóa/mở khóa và xác nhận tài khoản bị khóa không đăng nhập được), ngoại lệ `UC01` (sai mật khẩu 5 lần liên tiếp bị giới hạn tốc độ 5 phút), phiên hết hạn, kết nối HTTPS/WSS và dữ liệu mật khẩu lưu dạng băm.
- [ ] Ghi môi trường, bộ dữ liệu và cách đo. Đối chiếu API thông thường với mục tiêu ≤ 1,5 giây và cập nhật Socket.IO với mục tiêu ≤ 500 ms khi mạng ổn định. Ghi nhận mức độ sẵn sàng theo thời gian quan sát trong khung giờ demo so với mốc 99,5% (`NFR-06`) và nêu rõ giới hạn *cold start* nếu triển khai trên gói miễn phí của Render.
- [ ] Ghi riêng kết quả đạt, chưa đạt và chưa đo. Mở issue báo lỗi cho vấn đề tái hiện được.

## RH-12 Hỗ trợ nhiều tiến trình API

**P2 · Backend và triển khai**  
Thực hiện khi nhóm cần chạy nhiều instance API sau cùng một địa chỉ. Bản demo hiện dùng một tiến trình.

- [ ] Hai instance dùng cùng kho dữ liệu và chia sẻ trạng thái giới hạn đăng nhập.
- [ ] Bếp và Phục vụ kết nối ở hai instance khác nhau vẫn nhận sự kiện món. Đăng xuất hoặc thu hồi phiên có hiệu lực khi request đi qua instance khác.
- [ ] Có kịch bản kiểm thử hai instance và ghi các biến cấu hình phát sinh trong README.

## RH-13 Đồng bộ tài liệu thiết kế với phiên bản nộp

**P1 · Tài liệu · Thành phẩm thiết kế trong `docs/proposal.md` §4.2**

- [ ] Đối chiếu yêu cầu, use case, prototype, ERD và từ điển dữ liệu với mã nguồn và migration của bản nộp. Cập nhật sơ đồ luồng dữ liệu và sơ đồ tuần tự cho các luồng chính.
- [ ] Hoàn thiện đặc tả API và Socket.IO với đường dẫn, quyền, ví dụ request/response, lỗi và payload sự kiện khớp bản triển khai.
- [ ] Liên kết từ README đến tài liệu phân tích, thiết kế, prototype và đặc tả tích hợp. Ghi rõ các điều chỉnh phạm vi đã thống nhất (bao gồm phương án in hóa đơn qua trình duyệt của RH-10 và phạm vi kiểm kê `FR-INV-04` nếu có).

## RH-14 Lập bảng nghiệm thu yêu cầu và báo cáo kiểm thử

**P1 · QA · Thành phẩm kiểm thử trong `docs/proposal.md` §4.4**  
Tổng hợp kết quả RH-02, RH-04, RH-10 và RH-11 cùng kiểm thử các tính năng bổ sung.

- [ ] Mỗi FR, Use Case và NFR có kịch bản kiểm thử, kết quả và người xác nhận. Hoàn thiện kiểm thử đơn vị cho logic chính và kiểm thử tích hợp cho các API theo phạm vi của phiên bản nộp.
- [ ] Ghi thiết bị, trình duyệt, commit hoặc tag, dữ liệu mẫu và bằng chứng. Gắn issue cho từng điểm chưa đạt, ghi cách xử lý và kết quả kiểm tra lại.
- [ ] Báo cáo nêu rõ tiêu chí đạt, chưa đạt và chưa kiểm chứng. Không đóng yêu cầu chưa đạt nếu chưa có điều chỉnh phạm vi được chấp thuận.

## RH-15 Chuẩn bị bản bàn giao và phương án vận hành

**P1 · Triển khai và bàn giao · Thành phẩm trong `docs/proposal.md` §4.5**  
Phụ thuộc RH-03, RH-13 và RH-14.

- [ ] Có hướng dẫn sử dụng theo bốn vai trò, kịch bản trình diễn và dữ liệu demo. Thành viên khác có thể chạy lại luồng trình diễn dựa trên hướng dẫn.
- [ ] Ghi cấu hình sao lưu phù hợp môi trường demo. Tạo ít nhất một bản sao lưu và kiểm tra khôi phục vào cơ sở dữ liệu thử riêng. Ghi cách theo dõi API và trạng thái kết nối thời gian thực.
- [ ] Tập hợp link GitHub, commit hoặc tag bản nộp, link demo, prototype, tài liệu và báo cáo kiểm thử. Đối chiếu danh sách này với biểu mẫu nộp và tiêu chí của giảng viên khi nhóm có các tiêu chí đó.

## Gợi ý chia việc cho bốn thành viên

| Phần việc | Issue bắt đầu |
|---|---|
| Repo và triển khai | RH-01, RH-03, RH-15 |
| Frontend và thiết bị | RH-04, RH-07, RH-10 |
| Tính năng và dữ liệu | RH-05, RH-06, RH-08, RH-09 |
| Kiểm thử và nghiệm thu | RH-02, RH-11, RH-14 |

Cả nhóm đối chiếu tài liệu của phần mình phụ trách trong RH-13.

Sau khi có bản demo chạy được, ưu tiên sửa các lỗi chặn quy trình đặt bàn đến thanh toán trước khi bổ sung các hạng mục P1.

## Điều kiện chốt bản nộp

- [ ] Bản demo hoàn thành luồng nghiệp vụ và qua kiểm tra trình duyệt với dữ liệu thật từ API.
- [ ] Sáu bản mẫu Figma đã qua đối chiếu ở RH-04. Mọi khác biệt được nhóm xác nhận.
- [ ] Yêu cầu chức năng và phi chức năng trong phạm vi nộp có kết quả nghiệm thu ở RH-14.
- [ ] Tài liệu, hướng dẫn và link bàn giao đầy đủ theo RH-13 và RH-15. Đối chiếu lần cuối với tiêu chí của giảng viên.

## Chi tiết triển khai frontend và backend

Dùng các mã con dưới đây khi chia việc thành nhiều GitHub Issue hoặc PR. Ví dụ, RH-05-BE chuẩn bị API tải ảnh và RH-05-FE nối biểu mẫu vào API đó. Chỉ đóng issue cha khi frontend và backend đã chạy chung qua tiêu chí nghiệm thu. Các endpoint ghi **đề xuất** là phần cần bổ sung. Đường dẫn API dưới đây đều có tiền tố `/api`. Tên file mới có thể điều chỉnh theo cách triển khai.

### Frontend theo màn hình

| Việc | File cần sửa hoặc thêm | Thao tác và dữ liệu phải thấy trên web | Kiểm tra để đóng |
|---|---|---|---|
| **RH-04-FE-A · Đăng nhập và bố cục** | `apps/web/src/main.tsx`, `style.css`, `ui.tsx` | Bốn lựa chọn vai trò theo Figma, form đăng nhập và điều hướng theo vai trò API trả về. Chuẩn hóa trạng thái đang tải, lỗi, rỗng và nút đang gửi trên các màn hình chính. | Chọn vai trò trên giao diện không làm thay đổi quyền của tài khoản. Reload và đăng xuất cho kết quả đúng. So ảnh với bản mẫu ở ba kích thước trong RH-04. |
| **RH-04-FE-B · Quản lý** | `admin.tsx`, `inventory.tsx`, `style.css` | Dashboard có bộ lọc, số liệu và danh sách món bán chạy. Thực đơn có nhóm, tìm món, chỉnh sửa và trạng thái phục vụ. Kho có các khu vực tồn, nhập, xuất và cảnh báo. Giữ màn hình nhân viên trong điều hướng Quản lý. | Số liệu lấy từ API. Khi đổi bộ lọc hoặc lưu biểu mẫu, dữ liệu làm mới đúng và lỗi không làm mất nội dung vừa nhập. |
| **RH-04-FE-C · Phục vụ** | `service.tsx`, `style.css` | Lưới bàn và lọc trạng thái. Xem lịch, đặt bàn, xếp khách, chọn món theo nhóm, tăng/giảm số lượng, ghi chú và gửi bếp. | Tại 390×844, hoàn thành thao tác một tay. Gửi lỗi giữ lựa chọn món để thử lại. Khi lịch hoặc bàn đã đổi, tải lại trạng thái và hiển thị thông báo. |
| **RH-04-FE-D · POS** | `cashier.tsx`, `style.css` | Danh sách bàn đang phục vụ, chi tiết hóa đơn, nhập mã hoặc số tiền giảm, chọn phương thức, tiền khách đưa, tiền thối lại và tra cứu. | Đổi thông tin ảnh hưởng giá thì xem trước lại. Khi giá hoặc giỏ món đã đổi, hiển thị yêu cầu xem lại thay vì xác nhận theo báo giá cũ. |
| **RH-05-FE · Ảnh món** | `admin.tsx`, `api.ts`, `types.ts` | Chọn ảnh, xem trước, tải bằng `FormData`, hiển thị tiến trình hoặc trạng thái đang tải. Chỉ gửi URL đã nhận được khi lưu món. | Tải lại vẫn thấy ảnh. Khi thay ảnh thất bại, ảnh cũ còn nguyên. Món đã có URL vẫn hiển thị. |
| **RH-06-FE · Mã giảm giá** | `main.tsx`, `cashier.tsx`, `api.ts`, `types.ts`; có thể thêm `vouchers.tsx` | Màn hình Quản lý liệt kê và tạo mã, hiển thị loại giảm, giá trị, thời hạn và mức tối thiểu. Thu ngân áp dụng mã ở bước xem trước. | Tạo mã bằng tài khoản Quản lý, sau đó thử ở POS với hóa đơn đủ và không đủ điều kiện. |
| **RH-07-FE · KDS** | `main.tsx`, `kitchen.tsx`, `ui.tsx`, `style.css` | Chia trạng thái chờ, đang chế biến, hoàn thành. Hiển thị thời gian chờ, kết nối và lối vào kho bếp. Bật âm báo sau tương tác của người dùng. | Một sự kiện đơn mới phát tối đa một lần. Sau reconnect, tải lại hàng đợi, không thêm thẻ trùng. |
| **RH-08/09-FE · Báo cáo** | `admin.tsx`, `api.ts`, `types.ts` | Hiển thị thống kê theo 24 giờ, nhãn múi giờ và khoảng ngày. Thêm nút tải Excel/PDF theo bộ lọc và xử lý lỗi tải. | Tổng và bộ lọc trên tệp khớp với màn hình; kỳ rỗng vẫn hiển thị được. |

### Backend và hợp đồng tích hợp

| Việc | API và file | Dữ liệu, kiểm tra quyền và kết quả cần xác nhận |
|---|---|---|
| **RH-05-BE · Upload ảnh** | Đề xuất `POST /menu-images`. Sửa `catalog.ts` hoặc thêm `menu-upload.ts` và đăng ký trong `app.ts`. | Chỉ Quản lý tải một tệp ảnh multipart. Kiểm tra nội dung ảnh, giới hạn tệp đầu vào và nén còn tối đa 2 MB. Trả URL có thể mở lại sau khi tải trang. Dùng nơi lưu bền vững trên môi trường demo. Việc tải thất bại không cập nhật ảnh món cũ. |
| **RH-06-BE · Voucher** | Tái sử dụng `POST /vouchers`, đề xuất `GET /vouchers` trong `checkout.ts`. POS tiếp tục dùng `POST /visits/:id/invoice-preview` và `POST /visits/:id/checkout`. | Chỉ Quản lý được đọc danh sách quản trị và tạo mã. Kiểm tra mã trùng, giá trị giảm, thời hạn và mức tiền tối thiểu. Xem trước và thanh toán dùng cùng quy tắc tính tiền. Kiểm thử mã hết hạn giữa hai bước, báo giá không còn hợp lệ và gửi lặp yêu cầu thanh toán. |
| **RH-07-BE · Đồng bộ máy bếp** | Dùng `GET /kitchen/queue`, `PATCH /order-items/:id` và các sự kiện hiện có trong `orders.ts`, `app.ts`. | Chốt trường nhận diện đơn và mốc thời gian gửi để giao diện tính thời gian chờ. API kiểm tra vai trò và chuyển trạng thái hợp lệ. Khi kết nối lại, hàng đợi từ API là nguồn đối chiếu. Kiểm tra trạng thái khi hai thiết bị thao tác liên tiếp. |
| **RH-08-BE · Giờ cao điểm** | Đề xuất `GET /reports/peak-hours?from=YYYY-MM-DD&to=YYYY-MM-DD` trong `reports.ts`. | Chỉ Quản lý. Đếm lượt phục vụ theo `table_visits.opened_at`, quy đổi sang giờ Việt Nam. Trả 24 nhóm giờ, điền 0 ở giờ trống. Dùng quy ước ngày kết thúc loại trừ và giới hạn 365 ngày như API doanh thu. Kiểm thử dữ liệu sát ranh giới ngày. |
| **RH-09-BE · Xuất báo cáo** | Đề xuất `GET /reports/export?format=xlsx&from=...&to=...&group=...`. Có thể thêm `report-export.ts`. | Chỉ Quản lý. Kiểm tra định dạng `xlsx` hoặc `pdf`, lọc cùng quy tắc với dashboard và tái sử dụng truy vấn/tổng hợp báo cáo. Trả đúng kiểu nội dung và tên tệp tải xuống. Kiểm thử tổng tiền, tiếng Việt và kỳ rỗng ở cả hai định dạng. |
| **RH-10/11-BE · Nghiệm thu hồi quy** | `auth.ts`, `checkout.ts`, `inventory.ts`, `tests/workflow.test.ts`, `tests/auth.test.ts`, `tests/checkout.test.ts`, `tests/inventory.test.ts` và các tệp kiểm thử bổ sung nếu cần. | Giữ thanh toán, hóa đơn và thay đổi trạng thái bàn trong cùng giao dịch. Thử in lại sau lỗi in mà không tạo hóa đơn mới. Với kho, một dòng xuất vượt tồn làm toàn phiếu hoàn tác. Kiểm tra phân quyền ở API, kể cả khi gửi request trực tiếp. |

### Thứ tự ghép frontend và backend

1. Chạy RH-01 và RH-02 để có mốc đối chiếu. Các việc về bố cục và màn hình hiện có trong RH-04 dùng được API đang có, nên có thể làm song song.
2. Với ảnh, voucher và báo cáo, thống nhất trước route, quyền, request/response mẫu và lỗi cần hiển thị. Frontend có thể dựng màn hình theo hợp đồng đó trong khi backend viết API.
3. Tích hợp theo lát cắt hoàn chỉnh. Thử tải ảnh → lưu món → reload, tạo voucher → áp dụng tại POS, nhận order → cập nhật trạng thái bếp, và lọc báo cáo → tải tệp → đối chiếu tổng.
4. Sau khi ghép, chạy `npm run check`, `npm run build` và `npm test`. Đưa ảnh hoặc bước kiểm tra trình duyệt và kết quả API vào PR. Nếu thay đổi schema, thêm migration sau `001_initial.sql` và kiểm tra cả cơ sở dữ liệu mới lẫn cơ sở dữ liệu đã chạy migration cũ.

Các mục này là đặc tả triển khai trong backlog. Chốt các endpoint đề xuất trước khi chia nhánh để frontend và backend dùng cùng hợp đồng.