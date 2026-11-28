# NHẬP MÔN CÔNG NGHỆ PHẦN MỀM

## Project Proposal

### 1. Bảng đánh giá thành viên nhóm 7

| MSSV | Họ Tên | % đóng góp (tối đa 100%) |
|---|---|---|
| 24120090 | Đặng Hồng Minh | 100% |
| 24120313 | Trần Kiến Hòa | 100% |
| 24120405 | Đinh Tiến Phát | 100% |
| 24120479 | Vũ Đức Trung | 100% |

### 2. Phát biểu bài toán sơ lược

#### 2.1. Bối cảnh bài toán

Trong lĩnh vực kinh doanh dịch vụ ăn uống, nhà hàng phải phối hợp nhiều hoạt động có liên hệ chặt chẽ với nhau: quản lý thực đơn, sắp xếp bàn, tiếp nhận đặt bàn, ghi nhận order, chế biến, lập hóa đơn, thanh toán và kiểm soát nguyên liệu. Hiện tại, phần lớn các nhà hàng vừa và nhỏ vẫn vận hành chủ yếu bằng sổ sách hoặc các công cụ riêng lẻ, khiến thông tin bị phân tán giữa các bộ phận và dẫn đến nhiều vấn đề:

- Sai sót và chậm trễ trong ghi nhận order.
- Khó kiểm soát trạng thái bàn.
- Thiếu kiểm soát nguyên liệu.
- Thiếu minh bạch về tài chính.

Xuất phát từ thực trạng trên, nhóm 7 đề xuất xây dựng **RestoHub** — một ứng dụng web tập trung hóa và số hóa các hoạt động vận hành cơ bản của nhà hàng, giúp các bộ phận sử dụng chung nguồn dữ liệu, giảm thao tác thủ công, hạn chế sai sót và hỗ trợ người quản lý nắm bắt tình hình hoạt động kịp thời.

#### 2.2. Đối tượng người dùng

Hệ thống phục vụ bốn nhóm người dùng chính:

| Vai trò | Mô tả nghiệp vụ |
|---|---|
| **Quản lý** | Toàn quyền quản trị hệ thống: quản lý tài khoản nhân viên, điều chỉnh thực đơn, quản lý sơ đồ bàn, xem báo cáo thống kê doanh thu theo ngày / tuần / tháng. |
| **Thu ngân** | Quản lý và thanh toán hóa đơn, quản lý giảm giá, khách hàng và doanh thu. |
| **Phục vụ** | Quản lý bàn, tiếp nhận order từ khách hàng, gửi order về bếp, cập nhật yêu cầu bổ sung hoặc hủy món. |
| **Bếp / Pha chế** | Nhận danh sách món cần chế biến theo thứ tự ưu tiên, cập nhật trạng thái chế biến để phục vụ và thu ngân nắm được tiến độ. |

#### 2.3. Quy trình nghiệp vụ chính

Quy trình vận hành tổng quát của nhà hàng khi sử dụng hệ thống RestoHub được thể hiện qua sơ đồ luồng nghiệp vụ dưới đây:

```mermaid
flowchart TD
    subgraph S1["Khách hàng & Phục vụ"]
        A["Khách đến nhà hàng"] --> B["Phục vụ kiểm tra bàn & xếp chỗ"]
        B --> C["Cập nhật trạng thái: Đang phục vụ"]
        C --> D["Ghi nhận món ăn & ghi chú trên thiết bị"]
        D --> E["Xác nhận gửi Order"]
    end

    subgraph S2["Hệ thống RestoHub"]
        E -->|Đồng bộ WebSocket| F["Xử lý & chuyển tiếp đơn"]
        F --> G[("Lưu trữ dữ liệu Order")]
        J -->|Thông báo hoàn thành| K["Gửi thông báo đến phục vụ"]
    end

    subgraph S3["Khu vực Bếp / Pha chế"]
        F --> H["Màn hình bếp nhận danh sách món"]
        H --> I["Chế biến món ăn theo thứ tự"]
        I --> J["Đánh dấu: Hoàn thành món"]
    end

    subgraph S4["Phục vụ & Thu ngân"]
        K --> L["Phục vụ mang món ra bàn"]
        L --> M["Khách yêu cầu thanh toán"]
        M --> N["Thu ngân mở hóa đơn bàn"]
        N --> O["Áp dụng giảm giá & Xác nhận thanh toán"]
        O --> P["In hóa đơn & Chuyển bàn về Trống"]
    end

    subgraph S5["Quản lý"]
        P -.-> Q["Xem báo cáo doanh thu & thống kê trên Dashboard"]
    end
```

#### 2.4. Môi trường hoạt động

Hệ thống RestoHub được vận hành theo mô hình ứng dụng web tập trung với môi trường hoạt động tiêu chuẩn:

- **Phía người dùng (Client):**
  - **Trình duyệt web:** Google Chrome (hỗ trợ chuẩn HTML5, CSS3 và ES6+).
- **Phía máy chủ (Server) & Cơ sở dữ liệu:**
  - **Máy chủ ứng dụng:** Nền tảng đám mây Render (môi trường Linux, Node.js v18 LTS).
  - **Cơ sở dữ liệu:** Hệ quản trị CSDL quan hệ PostgreSQL (lưu trữ trên Supabase).
- **Môi trường mạng & kết nối:**
  - Mạng Internet thông qua kết nối Wi-Fi ổn định tại nhà hàng.
  - Giao thức truyền thông HTTPS và WebSocket (Socket.IO) để đồng bộ dữ liệu thời gian thực.

#### 2.5. Ràng buộc về thiết kế & triển khai

##### 2.5.1. Ràng buộc về công nghệ

Hệ thống chốt sử dụng các công nghệ tiêu chuẩn và tối ưu nhất cho việc phát triển:

| Hạng mục | Công nghệ / Quy ước lựa chọn |
|---|---|
| **Ngôn ngữ lập trình** | TypeScript (sử dụng đồng nhất cho cả Frontend và Backend) |
| **Framework Backend** | Express.js (Node.js runtime) |
| **Framework Frontend** | React.js (kết hợp Vite làm build tool) |
| **Cơ sở dữ liệu** | PostgreSQL (lưu trữ trên nền tảng Supabase) |
| **Giao tiếp thời gian thực** | WebSocket (Socket.IO) |
| **Xác thực & phân quyền** | JSON Web Token (JWT) kết hợp Role-Based Access Control (RBAC) |
| **Kiến trúc hệ thống** | Client – Server, RESTful API |
| **Quản lý mã nguồn** | Git, GitHub |
| **Thiết kế giao diện** | Figma |
| **Chuẩn tài liệu** | Markdown |

##### 2.5.2. Ràng buộc về thiết kế và vận hành hệ thống

Dựa trên đặc thù vận hành của nhà hàng, hệ thống phải tuân thủ các ràng buộc cốt lõi sau:

- **Tính chính xác và nhất quán của dữ liệu:** Dữ liệu thực đơn, sơ đồ bàn, order và hóa đơn phải liên kết chặt chẽ; cập nhật trạng thái đồng bộ tức thì, ngăn chặn tình trạng trùng lặp dữ liệu hoặc tính toán sai lệch doanh thu khi nhiều bộ phận thao tác đồng thời.
- **Tính dễ sử dụng:** Giao diện trực quan, rõ ràng, tối ưu hóa thao tác nhập liệu để nhân viên phục vụ, thu ngân và bếp có thể xử lý nhanh chóng trong giờ cao điểm.
- **Phân quyền và an toàn dữ liệu:** Phân định rõ phạm vi truy cập theo vai trò, hạn chế rủi ro truy cập trái phép và bảo vệ an toàn dữ liệu tài chính của nhà hàng.
- **Hiệu năng và độ sẵn sàng:** Đảm bảo tốc độ phản hồi nhanh khi tra cứu và gửi đơn; cơ chế truyền tin thời gian thực qua WebSocket phải duy trì độ trễ thấp giữa nhân viên phục vụ và khu vực bếp.
- **Khả năng bảo trì và mở rộng:** Cấu trúc mã nguồn và cơ sở dữ liệu được tổ chức theo module hóa, thuận tiện cho việc kiểm thử, bảo trì và sẵn sàng mở rộng nghiệp vụ trong tương lai.

### 3. Giải pháp đề xuất

#### 3.1. Phần mềm

Phần mềm hỗ trợ nhân viên nhà hàng quản lý món ăn, bàn, đặt bàn, gọi món, thanh toán và nguyên liệu. Trong phạm vi đề xuất, nhân viên tiếp nhận yêu cầu của khách hàng và thao tác trên hệ thống; khách hàng không trực tiếp sử dụng phần mềm.

##### 3.1.1. Danh sách các chức năng phần mềm

###### Bảng câu chuyện người dùng (User Story)

| Nhu cầu | Yêu cầu |
| --- | --- |
| Là người quản lý, tôi muốn cập nhật thực đơn để nhân viên biết các món đang phục vụ và giá bán. | Quản lý món ăn |
| Là nhân viên phục vụ và lễ tân, tôi muốn xem tình trạng bàn và ghi nhận yêu cầu đặt bàn để sắp xếp chỗ ngồi cho khách, tránh trùng lặp. | Quản lý bàn và đặt bàn |
| Là nhân viên phục vụ, tôi muốn ghi nhận món khách gọi theo từng bàn để chuyển đúng yêu cầu cho bếp và tính tiền. Là nhân viên bếp, tôi muốn xem danh sách món được chuyển đến để chuẩn bị món cho đúng bàn. | Gọi món và tiếp nhận tại bếp |
| Là thu ngân, tôi muốn tính tiền từ danh sách món đã gọi để thanh toán nhanh và hạn chế sai sót. | Thanh toán |
| Là nhân viên kho, tôi muốn theo dõi lượng nguyên liệu nhập, xuất và còn lại để chuẩn bị nguyên liệu cho nhà hàng. | Quản lý nguyên liệu |

###### Danh sách chức năng chi tiết và quy định liên quan

1. **Quản lý món ăn:**
   - *Chức năng:* Thêm, sửa, tìm kiếm món ăn với các thông tin gồm mã món, tên món, nhóm món, giá bán và tình trạng phục vụ.
   - *Quy định liên quan:* Mã món không trùng nhau; Giá bán phải lớn hơn 0; Món ngừng phục vụ vẫn được giữ trong lịch sử hóa đơn.

2. **Quản lý bàn và đặt bàn:**
   - *Chức năng:* Người quản lý thêm, sửa số bàn và số chỗ ngồi. Nhân viên xem và cập nhật trạng thái bàn (trống, đang phục vụ, chờ dọn); tạo mới, cập nhật, hủy và tra cứu phiếu đặt bàn (lưu tên khách, số điện thoại, số người, khoảng thời gian dự kiến sử dụng và bàn được đặt).
   - *Quy định liên quan:* Số bàn không trùng nhau; Số chỗ ngồi và số người đặt là số nguyên dương; Thời gian kết thúc đặt bàn phải sau thời gian bắt đầu; Bàn phải đủ chỗ và không có phiếu đặt còn hiệu lực trùng khoảng thời gian đó; Nhân viên kiểm tra cả lịch đặt và trạng thái thực tế của bàn trước khi xếp khách vào bàn; Bàn đang phục vụ chuyển sang chờ dọn sau khi thanh toán và chỉ trở về trạng thái trống sau khi đã dọn xong.

3. **Gọi món và tiếp nhận tại bếp:**
   - *Chức năng:* Lập phiếu gọi món theo bàn, thêm món, nhập số lượng và ghi chú; gửi danh sách món đến màn hình bếp kèm số bàn; bếp tiếp nhận và theo dõi danh sách món cần chuẩn bị.
   - *Quy định liên quan:* Chỉ chọn món đang phục vụ; Số lượng phải là số nguyên dương; Nếu cần sửa hoặc hủy món đã gửi, nhân viên phục vụ trao đổi trực tiếp với bếp và chỉ cập nhật phiếu sau khi bếp đồng ý.

4. **Thanh toán:**
   - *Chức năng:* Lập hóa đơn gồm món ăn, số lượng, đơn giá và tổng tiền; ghi nhận thanh toán, in và tra cứu hóa đơn.
   - *Quy định liên quan:* Tổng tiền bằng tổng số lượng nhân đơn giá của các món không bị hủy; Đơn giá được lưu lúc gọi món; Sau khi thu ngân xác nhận đã nhận tiền, hóa đơn được đánh dấu đã thanh toán và bàn chuyển sang chờ dọn; Hóa đơn đã thanh toán không được sửa nội dung hoặc thanh toán lần nữa.

5. **Quản lý nguyên liệu:**
   - *Chức năng:* Thêm, sửa thông tin nguyên liệu gồm mã, tên và đơn vị tính; lập phiếu nhập, xuất và tra cứu tồn kho.
   - *Quy định liên quan:* Mã nguyên liệu không trùng nhau; Số lượng nhập, xuất phải lớn hơn 0 và số lượng xuất không vượt quá tồn kho; Tồn kho được cập nhật theo các phiếu nhập, xuất đã ghi nhận, chưa tự động trừ theo món ăn được gọi.

##### 3.1.2. Kiến trúc tổng thể phần mềm

Nhóm đề xuất xây dựng ứng dụng web theo mô hình kiến trúc ba lớp (3-tier architecture): **Lớp giao diện**, **Lớp xử lý nghiệp vụ** và **Lớp truy cập dữ liệu**, kết hợp cơ chế WebSocket để trao đổi dữ liệu thời gian thực giữa các bộ phận:

```mermaid
graph TD
    subgraph UI ["1. Lớp Giao diện (Frontend - React.js & Vite)"]
        UI1["Màn hình Quản lý"]
        UI2["Màn hình Phục vụ (Mobile)"]
        UI3["Màn hình Bếp (Tablet)"]
        UI4["Màn hình Thu ngân (POS)"]
    end

    subgraph BLL ["2. Lớp Xử lý nghiệp vụ (Backend - Node.js & Express.js)"]
        B1["Xử lý Thực đơn & Món ăn"]
        B2["Xử lý Bàn & Đặt bàn"]
        B3["Xử lý Gọi món & Điều phối Bếp"]
        B4["Xử lý Thanh toán & Hóa đơn"]
        B5["Xử lý Nhập/Xuất Nguyên liệu"]
        WS["Kênh Realtime (Socket.IO)"]
    end

    subgraph DAL ["3. Lớp Truy cập dữ liệu (Data Access Layer)"]
        D1["Truy vấn & Cập nhật dữ liệu"]
    end

    subgraph DB ["Cơ sở dữ liệu (PostgreSQL)"]
        DB1[("Thực đơn, Bàn, Order, Hóa đơn, Nguyên liệu")]
    end

    UI -->|HTTP REST API| BLL
    UI2 <-->|WebSocket Realtime| WS
    UI3 <-->|WebSocket Realtime| WS
    BLL --> DAL
    DAL --> DB1
```

| Thành phần | Công nghệ | Vai trò |
| --- | --- | --- |
| **Lớp giao diện** | React.js, Vite | Cung cấp các màn hình theo quyền của người dùng: quản lý món ăn, bàn và đặt bàn, gọi món, tiếp nhận món tại bếp, thanh toán và nguyên liệu. Lớp này nhận thông tin người dùng nhập, gửi yêu cầu đến lớp xử lý nghiệp vụ và hiển thị kết quả. |
| **Lớp xử lý nghiệp vụ** | Node.js, Express.js, Socket.IO | Kiểm tra quyền thao tác và các quy định ở mục 3.1.1; xử lý các quy tắc nghiệp vụ về thực đơn, đặt bàn, gọi món, thanh toán và nhập/xuất nguyên liệu. Đồng thời điều phối truyền tin thời gian thực (real-time) qua WebSocket giữa phục vụ và bếp. Mọi thay đổi dữ liệu đều được kiểm tra chặt chẽ tại máy chủ trước khi lưu. |
| **Lớp truy cập dữ liệu** | Data Access Layer | Đọc và ghi thông tin món ăn, bàn, phiếu đặt bàn, phiếu gọi món, hóa đơn, nguyên liệu và phiếu nhập/xuất trong cơ sở dữ liệu theo yêu cầu của lớp xử lý nghiệp vụ. |

#### 3.2. Phần cứng
##### 3.2.1. Phía máy chủ
Hệ thống có thể triển khai trên nền tảng đám mây hoặc máy tính nội bộ đóng vai trò server:
- **CPU:** Tối thiểu 1 vCPU.
- **RAM:** Tối thiểu 1 GB.
- **Ổ cứng lưu trữ:** Tối thiểu 10 GB dung lượng trống.

##### 3.2.2. Thiết bị đầu cuối
Hệ thống hoạt động theo mô hình web-based nên các thiết bị đầu cuối chỉ cần trình duyệt hiện đại và kết nối mạng ổn định. Thiết bị được lựa chọn phù hợp với đặc thù công việc của từng bộ phận:

- **Quầy Thu ngân / Quản lý:** Sử dụng **PC hoặc Laptop** — phù hợp để thao tác trên màn hình lớn khi tính tiền, in hóa đơn và xem báo cáo thống kê.
- **Nhân viên Phục vụ:** Sử dụng **Điện thoại thông minh** — gọn nhẹ, tiện cầm tay khi di chuyển giữa các bàn để ghi nhận và gửi order.
- **Khu vực Bếp / Pha chế:** Sử dụng **Máy tính bảng** gắn cố định tại bếp — màn hình đủ lớn để đọc danh sách món cần chế biến theo thời gian thực khi tay bận.

### 4. Kế hoạch phát triển

#### Mô hình quy trình phát triển: Quy trình Thác nước (Waterfall Model)

Nhóm 7 quyết định **áp dụng chính thức mô hình Thác nước truyền thống (Waterfall Model)** cho toàn bộ vòng đời phát triển dự án RestoHub. Dự án được phân kỳ thực hiện chi tiết theo 5 giai đoạn tuần tự như sau:

#### 4.1. Phân tích yêu cầu
**Tuần 1 - Tuần 2**
- Khảo sát quy trình nghiệp vụ thực tế của mô hình nhà hàng ăn uống.
- Thu thập yêu cầu chức năng và phi chức năng.
- Xây dựng tài liệu Đặc tả yêu cầu phần mềm, hoàn thiện User Stories và Use Case Diagram.
- Biên soạn, rà soát và đóng gói tài liệu phân tích yêu cầu.
- **Thành phẩm:** Tài liệu Phân tích & Đặc tả yêu cầu phần mềm.

#### 4.2. Thiết kế phần mềm
**Tuần 3 - Tuần 4**
- **Thiết kế kiến trúc và luồng xử lý:** Cụ thể hóa kiến trúc 3 tầng; xây dựng Sơ đồ luồng dữ liệu và Sơ đồ tuần tự.
- **Thiết kế cơ sở dữ liệu:** Xây dựng Mô hình thực thể kết hợp (ERD), thiết kế lược đồ quan hệ vật lý (chuẩn hóa 3NF) trên PostgreSQL lưu trữ đầy đủ 5 phân hệ.
- **Thiết kế giao diện người dùng (UI/UX):** Xây dựng Wireframe và Prototype tương tác hoàn chỉnh trên Figma tương thích với từng loại thiết bị: giao diện PC cho Thu ngân/Quản lý, giao diện Mobile cho Phục vụ, giao diện Tablet cho Bếp.
- **Thiết kế giao tiếp và tích hợp:** Xây dựng tài liệu đặc tả chuẩn RESTful API và danh mục các sự kiện truyền tin hai chiều qua WebSocket (Socket.IO).
- **Thành phẩm:** 
  - Tài liệu Thiết kế phần mềm hoàn chỉnh.
  - Bản thiết kế CSDL (Sơ đồ ERD và Data Dictionary).
  - Bộ nguyên mẫu tương tác giao diện người dùng (Figma Prototype).
  - Tài liệu đặc tả API và giao thức WebSocket.

#### 4.3. Cài đặt (implement) phần mềm
**Tuần 5 - Tuần 7**
- Khởi tạo kiến trúc dự án đa tầng (Frontend React.js + Vite, Backend Node.js + Express.js, CSDL PostgreSQL).
- Cài đặt cơ chế xác thực và phân quyền truy cập theo vai trò (Quản lý, Thu ngân, Phục vụ, Bếp).
- Lập trình các RESTful API phục vụ đầy đủ 5 phân hệ nghiệp vụ: Quản lý món ăn, Quản lý bàn & đặt bàn, Gọi món, Thanh toán và Quản lý nguyên liệu (nhập/xuất/kiểm kho).
- Lập trình giao diện người dùng Responsive theo bản thiết kế Figma (tương thích PC, Tablet và Smartphone).
- Cài đặt kênh truyền thông hai chiều thời gian thực bằng Socket.IO để đồng bộ tức thời danh sách món cần làm giữa Phục vụ và Bếp.
- Tích hợp kết nối API giữa giao diện Frontend và dịch vụ Backend.
- **Thành phẩm:** Mã nguồn hoàn chỉnh trên kho lưu trữ GitHub kèm tài liệu hướng dẫn thiết lập môi trường (README.md).

#### 4.4. Kiểm thử phần mềm
**Tuần 7 - Tuần 8**
- **Kiểm thử đơn vị:** Kiểm thử tự động cho các hàm xử lý logic cốt lõi.
- **Kiểm thử tích hợp & API:** Kiểm thử luồng dữ liệu giữa Frontend và Backend; kiểm thử toàn bộ RESTful API.
- **Kiểm thử đồng bộ thời gian thực:** Kiểm thử độ trễ và độ tin cậy của kết nối WebSocket.
- **Kiểm thử hệ thống:** Chạy kịch bản hoàn chỉnh từ lúc khách vào bàn, gọi món, bếp tiếp nhận, đến khi xuất hóa đơn.
- **Thành phẩm:** 
  - Bộ kịch bản kiểm thử chi tiết.
  - Báo cáo kết quả kiểm thử và danh mục lỗi đã khắc phục.

#### 4.5. Triển khai, bảo trì
**Tuần 9 - Tuần 10**
- **Triển khai hệ thống (Deployment):** Cấu hình môi trường và triển khai ứng dụng lên nền tảng đám mây (Frontend trên Vercel, Backend trên Render, CSDL PostgreSQL trên Supabase).
- **Thiết lập vận hành & Sao lưu:** Cấu hình sao lưu định kỳ (backup) cơ sở dữ liệu; giám sát trạng thái hoạt động và độ ổn định của kết nối thời gian thực.
- **Bàn giao & Hướng dẫn sử dụng:** Biên soạn tài liệu Hướng dẫn sử dụng chi tiết theo từng vai trò (Quản lý, Thu ngân, Phục vụ, Bếp).
- **Bảo trì & Tối ưu:** Tiếp nhận phản hồi từ người dùng thực tế tại nhà hàng để khắc phục lỗi phát sinh ngoài kịch bản kiểm thử và tinh chỉnh hiệu năng.
- **Thành phẩm:** 
  - Đường link ứng dụng trực tuyến hoạt động thực tế.
  - Tài liệu Hướng dẫn sử dụng và bàn giao hệ thống.

### 5. Kế hoạch nhân sự & chi phí
#### 5.1. Cấu trúc nhân sự

| Thành viên | Vai trò chính | Nhiệm vụ đảm trách cụ thể |
| --- | --- | --- |
| **Đặng Hồng Minh** | Project Manager & Phân tích nghiệp vụ | - Điều phối tiến độ chung của dự án, phân chia công việc và quản lý rủi ro.<br>- Phụ trách thu thập, phân tích yêu cầu và thiết kế bản mẫu giao diện người dùng trên Figma. |
| **Đinh Tiến Phát** | Backend Developer | - Thiết kế kiến trúc hệ thống và lược đồ cơ sở dữ liệu quan hệ (PostgreSQL).<br>- Xây dựng RESTful API cho đầy đủ 5 phân hệ nghiệp vụ và cài đặt kênh truyền thông thời gian thực bằng Socket.IO. |
| **Vũ Đức Trung** | Frontend Developer | - Lập trình giao diện người dùng Responsive bằng React.js + Vite theo thiết kế Figma.<br>- Tích hợp kết nối Frontend với Backend API và lắng nghe sự kiện WebSocket. |
| **Trần Kiến Hòa** | QA/Tester & DevOps | - Thiết kế kịch bản kiểm thử, thực hiện kiểm thử tự động, kiểm thử API và kiểm thử hệ thống đa thiết bị.<br>- Cấu hình môi trường và triển khai hệ thống lên nền tảng Cloud, thiết lập cơ chế sao lưu dữ liệu và biên soạn tài liệu hướng dẫn sử dụng. |

#### 5.2. Chi phí dự kiến
| STT | Khoản mục | Giải pháp / Nhà cung cấp | Chi phí dự kiến |
|---|---|---|---|
| 1 | Máy chủ lưu trữ Backend & CSDL | Gói Free Tier của Render (Web Service) và Supabase (PostgreSQL) | 0 VNĐ |
| 2 | Hosting giao diện Frontend | Gói Free của Vercel | 0 VNĐ |
| 3 | Tên miền hệ thống | Sử dụng subdomain miễn phí do Vercel cấp | 0 VNĐ |
| 4 | Thiết bị phục vụ thử nghiệm | Tận dụng Laptop, Smartphone và Tablet cá nhân của các thành viên | 0 VNĐ |
| 5 | Quản lý mã nguồn & Công cụ làm việc | GitHub, Figma, Trello | 0 VNĐ |
| 6 | In ấn tài liệu & Chi phí phát sinh | In ấn báo cáo đồ án nộp bộ môn + sinh hoạt nhóm | ~ 150.000 - 200.000 VNĐ |
| **Tổng cộng** | | | **~ 200.000 VNĐ** |
