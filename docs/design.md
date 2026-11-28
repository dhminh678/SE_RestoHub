# TRƯỜNG ĐẠI HỌC KHOA HỌC TỰ NHIÊN TP.HCM

**Khoa Công nghệ Thông tin — Bộ môn Công nghệ Phần mềm**

**Môn học** · Nhập môn Công nghệ Phần mềm

**Nhóm thực hiện** · Nhóm 7

# TÀI LIỆU THIẾT KẾ PHẦN MỀM RESTOHUB

RestoHub là ứng dụng web quản lý vận hành nhà hàng vừa và nhỏ. Tài liệu mô tả các thực thể nghiệp vụ, kiến trúc ba tầng, lược đồ PostgreSQL và giao diện phục vụ bốn vai trò: Quản lý, Phục vụ, Bếp/Pha chế và Thu ngân. Khách hàng đặt bàn, gọi món và thanh toán thông qua nhân viên.

## Mục lục

1. [Bảng đánh giá thành viên](#1-bảng-đánh-giá-thành-viên)
2. [Mô hình quan niệm](#2-mô-hình-quan-niệm)
3. [Thiết kế kiến trúc](#3-thiết-kế-kiến-trúc)
4. [Thiết kế dữ liệu](#4-thiết-kế-dữ-liệu)
   - [4.1 Sơ đồ dữ liệu](#41-sơ-đồ-dữ-liệu)
   - [4.2 Đặc tả dữ liệu](#42-đặc-tả-dữ-liệu)
5. [Thiết kế giao diện người dùng](#5-thiết-kế-giao-diện-người-dùng)
6. [Tài liệu tham chiếu](#6-tài-liệu-tham-chiếu)

## 1. Bảng đánh giá thành viên

| MSSV | Họ tên | Đóng góp (tối đa 100%) |
|---|---|---:|
| 24120090 | Đặng Hồng Minh | 100% |
| 24120313 | Trần Kiến Hòa | 100% |
| 24120405 | Đinh Tiến Phát | 100% |
| 24120479 | Vũ Đức Trung | 100% |

## 2. Mô hình quan niệm

### 2.1 Tổ chức phục vụ và thanh toán

Một **bàn ăn** có nhiều lượt đặt và nhiều lượt phục vụ theo thời gian. **Phiếu đặt bàn** giữ một bàn trong khoảng thời gian dự kiến và lưu thông tin liên hệ của người đặt. Khi khách đến, nhân viên kiểm tra bàn đã sẵn sàng rồi mở **lượt phục vụ**. Khách đến trực tiếp vẫn có thể có lượt phục vụ mà không cần phiếu đặt. Mỗi lượt phục vụ gom các lần gọi thêm của cùng nhóm khách để thu ngân chốt một hóa đơn.

```mermaid
erDiagram
    BAN_AN ||--o{ PHIEU_DAT_BAN : "được đặt"
    BAN_AN ||--o{ LUOT_PHUC_VU : "đón khách"
    PHIEU_DAT_BAN o|--o| LUOT_PHUC_VU : "được tiếp nhận"
    LUOT_PHUC_VU ||--o{ PHIEU_GOI_MON : "gom lượt gọi"
    PHIEU_GOI_MON ||--o{ DONG_GOI_MON : "gồm"
    NHOM_MON ||--o{ MON_AN : "phân loại"
    MON_AN ||--o{ DONG_GOI_MON : "được gọi"
    LUOT_PHUC_VU ||--o| HOA_DON : "được thanh toán"
    HOA_DON ||--|{ DONG_HOA_DON : "gồm"
    DONG_GOI_MON ||--o| DONG_HOA_DON : "được tính tiền"
    MA_GIAM_GIA o|--o{ HOA_DON : "được áp dụng"
```

**Hình 2.1.** Mô hình quan niệm bàn, gọi món và thanh toán.

Mỗi dòng gọi món giữ số lượng, ghi chú, đơn giá lúc gọi và tiến độ riêng. Mỗi dòng hóa đơn lấy từ một dòng gọi món còn hiệu lực và lưu thông tin tại thời điểm chốt. Nhờ đó, khách có thể gọi cùng món nhiều lần với ghi chú hoặc đơn giá khác nhau, và hóa đơn cũ vẫn in đúng sau khi sửa thực đơn.

### 2.2 Nhân viên và nguyên liệu

```mermaid
erDiagram
    VAI_TRO ||--o{ TAI_KHOAN : "được gán"
    TAI_KHOAN ||--o{ PHIEU_NHAP : "lập"
    TAI_KHOAN ||--o{ PHIEU_XUAT : "lập"
    PHIEU_NHAP ||--|{ DONG_NHAP : "gồm"
    PHIEU_XUAT ||--|{ DONG_XUAT : "gồm"
    NGUYEN_LIEU ||--o{ DONG_NHAP : "được bổ sung"
    NGUYEN_LIEU ||--o{ DONG_XUAT : "được sử dụng"
```

**Hình 2.2.** Mô hình quan niệm tài khoản và kho.

Mỗi tài khoản có một vai trò. Tài khoản nhân viên ghi nhận người lập đặt bàn, người mở lượt phục vụ, người lập phiếu gọi, thu ngân xác nhận thanh toán và người lập phiếu kho. Quản lý nhập nguyên liệu từ nhà cung cấp. Bếp/Pha chế hoặc Quản lý lập phiếu xuất theo lượng nguyên liệu thực tế lấy ra. Kiểm kê đối chiếu tồn hệ thống với lượng đếm thực tế theo từng đơn vị tính.

### 2.3 Quy tắc vòng đời

| Đối tượng | Quy tắc chuyển trạng thái |
|---|---|
| Bàn ăn | **Trống → Đang phục vụ → Chờ dọn → Trống**. Mở lượt phục vụ khi xếp khách. Thanh toán thành công chuyển bàn sang chờ dọn. Phục vụ xác nhận đã dọn xong để bàn nhận lượt mới. |
| Phiếu đặt bàn | **Còn hiệu lực → Đã nhận khách** hoặc **Đã hủy**. Phiếu còn hiệu lực qua giờ kết thúc được hiển thị là hết hạn. Giao diện đánh dấu **Đã đặt trước** khi bàn đang trống và có phiếu còn hiệu lực trong khung giữ bàn, bắt đầu 30 phút trước giờ hẹn. Đây là nhãn hiển thị từ lịch, còn trạng thái vận hành lấy từ bàn. |
| Dòng gọi món | **Nháp → Chờ chế biến → Đang chế biến → Hoàn thành → Đã phục vụ**. Dòng nháp có thể sửa hoặc bỏ. Dòng đã gửi chỉ được sửa/hủy khi bếp đồng ý. Thao tác hủy chuyển dòng sang **Đã hủy** và loại khỏi tiền hàng. Khi hai người sửa cùng dòng, máy chủ kiểm tra phiên bản để phát hiện yêu cầu đã cũ. |
| Lượt phục vụ | **Đang mở → Đã kết thúc** khi xác nhận thanh toán. Mọi đợt gọi thêm thuộc lượt đang mở. |
| Hóa đơn | POS tính bản xem trước khi thu ngân kiểm tra. Khi xác nhận đã nhận tiền, máy chủ tạo hóa đơn **Đã thanh toán** cùng các dòng chi tiết. Hóa đơn đã chốt chỉ được xem và in lại. |
| Phiếu kho | Bản nháp nằm trên biểu mẫu. Khi ghi nhận, phiếu, các dòng chi tiết và số tồn thay đổi trong cùng giao dịch. Điều chỉnh tồn sau kiểm kê đi qua phiếu nhập hoặc xuất. |

## 3. Thiết kế kiến trúc

### 3.1 Cây phân rã hệ thống

```mermaid
flowchart TB
    RH["RestoHub"]
    RH --> UI["Lớp giao diện"]
    RH --> APP["Lớp xử lý nghiệp vụ"]
    RH --> DATA["Lớp truy cập dữ liệu"]
    UI --> U1["Đăng nhập và điều hướng"]
    UI --> U2["Màn hình theo vai trò"]
    APP --> B1["Dịch vụ nghiệp vụ"]
    APP --> B2["Xác thực và đồng bộ"]
    DATA --> D1["Repository và giao dịch"]
    B1 --> B3["Thực đơn, Bàn và Đặt bàn"]
    B1 --> B4["Gọi món, Bếp và Thanh toán"]
    B1 --> B5["Kho và Báo cáo"]
    B2 --> B6["Tài khoản và phân quyền"]
    B2 --> B7["Sự kiện Socket.IO"]
```

**Hình 3.1.** Cây thành phần theo ba lớp của RestoHub.

| Lớp | Công nghệ và triển khai | Trách nhiệm |
|---|---|---|
| Giao diện | React, Vite, TypeScript trên Vercel | Hiển thị theo vai trò, kiểm tra dữ liệu nhập cơ bản, gọi API và cập nhật giao diện theo sự kiện. |
| Xử lý nghiệp vụ | Express.js, Node.js 18, TypeScript trên Render | Controller tiếp nhận yêu cầu, middleware kiểm tra JWT/RBAC, service thực hiện quy tắc nghiệp vụ. Socket.IO gửi thông báo thay đổi tới nhóm người dùng được phép. |
| Truy cập dữ liệu | Repository TypeScript ở máy chủ, PostgreSQL trên Supabase | Truy vấn tham số hóa, khóa bản ghi, thực hiện giao dịch và tổng hợp dữ liệu. Trình duyệt truy cập dữ liệu qua máy chủ. |

### 3.2 Các điểm thiết kế chính

- **Client–Server và phân lớp.** Giao diện gửi lệnh và lấy dữ liệu qua REST API trên HTTPS. Controller gọi service, service gọi các repository. Các repository tham gia cùng một giao dịch dùng chung kết nối. Mã xử lý nghiệp vụ dùng chung cho các yêu cầu từ nhiều màn hình.
- **Xác thực và phân quyền.** Máy chủ băm mật khẩu bằng bcrypt với cost tối thiểu 10 theo UC01. JWT hết hạn sau 12 giờ và mang mã phiên. Máy chủ kiểm tra hiệu lực phiên, trạng thái tài khoản và vai trò hiện tại trên REST lẫn Socket.IO. Đăng xuất thu hồi phiên và đóng các kết nối liên quan. Sau 5 lần đăng nhập sai liên tiếp từ một IP, máy chủ tạm chặn IP đó trong 5 phút. Bộ đếm có thời hạn và được chia sẻ giữa các tiến trình nếu triển khai nhiều bản sao máy chủ.
- **Đồng bộ thời gian thực.** Máy chủ phát sự kiện qua Socket.IO trên WSS sau khi giao dịch ghi dữ liệu hoàn tất. Giao diện cập nhật theo ID hoặc tải lại dữ liệu hiện hành qua REST. Sau khi kết nối lại, KDS nạp lại các món còn cần xử lý và phục vụ tải lại trạng thái bàn, lượt và món đang theo dõi.
- **Tính nhất quán.** Đặt bàn dùng ràng buộc chống giao nhau ở PostgreSQL. Các thao tác mở lượt và thanh toán khóa bàn trước. Mọi thay đổi dữ liệu tính tiền khóa cùng bản ghi lượt trước khi ghi. Kho cập nhật phiếu và số tồn trong cùng giao dịch. In hóa đơn dùng dữ liệu đã chốt sau khi thanh toán.
- **Theo dõi vận hành.** Tiêu chí nghiệm thu từ tài liệu phân tích gồm API thông thường ≤ 1,5 giây, đồng bộ gọi món và tiến độ ≤ 500 ms khi mạng ổn định và độ sẵn sàng ≥ 99,5% trong giờ mở cửa. Ghi log lỗi, đo riêng độ trễ REST và Socket.IO, theo dõi thời gian gián đoạn và sao lưu PostgreSQL định kỳ.

### 3.3 Phân quyền chức năng

| Chức năng | Quản lý | Phục vụ | Bếp / Pha chế | Thu ngân |
|---|---|---|---|---|
| Tài khoản, vai trò nhân viên | Tạo, sửa, ngừng sử dụng, gán vai trò | Tài khoản của mình để đăng nhập/đăng xuất | Như Phục vụ | Như Phục vụ |
| Thực đơn | Thêm, sửa, tìm, đổi trạng thái | Tra cứu món để gọi | Báo hết món theo UC05 | Xem thông tin món khi đối chiếu |
| Bàn và đặt bàn | Cấu hình bàn, xử lý đặt bàn | Tra cứu, đặt/sửa/hủy, xếp chỗ, xác nhận dọn | Xem số bàn trên KDS | Xem bàn phục vụ để tính tiền |
| Gọi món và bếp | Theo dõi vận hành | Lập, gửi, sửa/hủy theo quy tắc, xác nhận đã phục vụ | Nhận món, đổi tiến độ, phối hợp sửa/hủy | Xem món trong lượt để lập hóa đơn |
| Hóa đơn | Xem số liệu, tra cứu | Xem trạng thái bàn | — | Lập, áp dụng giảm giá, xác nhận, tra cứu và in |
| Kho | Danh mục, nhập/xuất, tra cứu, kiểm kê | — | Tra cứu tồn và lập phiếu xuất | — |
| Báo cáo doanh thu | Xem và xuất báo cáo | — | — | — |

### 3.4 Luồng xử lý và hợp đồng giao tiếp

```mermaid
sequenceDiagram
    participant PV as Phục vụ
    participant API as Máy chủ
    participant DB as PostgreSQL
    participant KDS as Màn hình bếp
    PV->>API: Gửi phiếu gọi món
    API->>DB: Kiểm tra và lưu phiếu, dòng món, giá chốt
    DB-->>API: Giao dịch hoàn tất
    API-->>PV: Trả mã phiếu và trạng thái
    API-->>KDS: NEW_ORDER_EVENT
    KDS->>API: Cập nhật tiến độ món
    API->>DB: Kiểm tra phiên bản và lưu trạng thái
    DB-->>API: Giao dịch hoàn tất
    API-->>PV: Thông báo tiến độ hoặc hoàn thành
```

**Hình 3.2.** Luồng gửi món và cập nhật trạng thái chế biến.

Các đường dẫn dưới đây có tiền tố `/api`. Máy chủ trả `400` cho dữ liệu sai định dạng, `401` cho phiên không hợp lệ, `403` khi thiếu quyền và `409` khi thao tác xung đột với dữ liệu hiện hành. Với `409`, giao diện tải lại dữ liệu liên quan và giữ phần nhập để nhân viên kiểm tra.

| Yêu cầu | Giao tiếp chính | Kiểm tra tại máy chủ |
|---|---|---|
| FR-AUTH / UC01 | `POST /auth/login`, `POST /auth/logout`, `GET/POST /employees`, `PATCH /employees/{id}` | Phiên, tài khoản hoạt động, tên đăng nhập duy nhất, vai trò được phép. |
| FR-MENU / UC02 | `GET/POST /menu-items`, `PATCH /menu-items/{id}`, `POST /menu-items/{id}/report-unavailable` | Mã duy nhất, giá dương, quyền sửa hoặc quyền báo hết món. |
| FR-TABLE / UC03 | `GET/POST /tables`, `PATCH /tables/{id}`, `GET/POST /reservations`, `PATCH /reservations/{id}`, `POST /tables/{id}/visits`, `POST /tables/{id}/cleaned` | Kiểm tra sức chứa, lịch còn hiệu lực và trạng thái thực tế của bàn. |
| FR-ORDER / UC04–05 | `POST /visits/{id}/orders`, `POST /orders/{id}/send`, `PATCH /order-items/{id}`, `GET /kitchen/queue` | Lượt mở, số lượng, đơn giá chốt, trạng thái món, quyền chuyển trạng thái và phiên bản dòng. |
| FR-PAY / UC06 | `POST /visits/{id}/invoice-preview`, `POST /visits/{id}/checkout`, `GET /invoices/{id}`, `GET /invoices` | Tổng tiền, giảm giá, phương thức, xác nhận món chưa xong nếu có và thanh toán một lần. |
| FR-INV / UC07 | `GET/POST /ingredients`, `PATCH /ingredients/{id}`, `GET/POST /stock-receipts`, `GET/POST /stock-issues` | Vai trò, đơn vị, số lượng dương, số tồn khả dụng tại thời điểm ghi nhận. |
| FR-REP / UC08 | `GET /reports/revenue`, `GET /reports/revenue/export` | Thời gian bắt đầu/kết thúc, khoảng tra cứu tối đa 365 ngày, hóa đơn đã thanh toán. |

| Sự kiện Socket.IO | Nơi nhận | Dữ liệu chính |
|---|---|---|
| `NEW_ORDER_EVENT` | KDS | Mã phiếu, số bàn, danh sách dòng món, tên món, số lượng, ghi chú, thời điểm gửi. |
| `ORDER_ITEM_UPDATED_EVENT`, `DISH_COMPLETED_EVENT` | Phục vụ theo phạm vi bàn và KDS | ID dòng, ID lượt, số bàn, trạng thái, phiên bản. |
| `TABLE_UPDATED_EVENT` | Các màn hình được xem sơ đồ bàn | ID bàn, trạng thái vận hành, thông tin lịch cần tải lại. |
| `MENU_UPDATED_EVENT` | Các màn hình sử dụng thực đơn | ID món, trạng thái phục vụ và tín hiệu tải lại danh sách. |

## 4. Thiết kế dữ liệu

### 4.1 Sơ đồ dữ liệu

PostgreSQL lưu danh mục, dữ liệu giao dịch và lịch sử. Sơ đồ Hình 4.1–4.2 thể hiện khóa chính, khóa ngoại và số lượng liên kết. Mục 4.2 đặc tả đầy đủ các cột, bao gồm các khóa ngoại theo dõi nhân viên được nêu dưới sơ đồ.

```mermaid
erDiagram
    dining_tables {
        bigint id PK
        varchar table_number UK
    }
    reservations {
        bigint id PK
        bigint table_id FK
    }
    table_visits {
        bigint id PK
        bigint table_id FK
        bigint reservation_id FK, UK
    }
    orders {
        bigint id PK
        bigint visit_id FK
    }
    order_items {
        bigint id PK
        bigint order_id FK
        bigint menu_item_id FK
    }
    menu_items {
        bigint id PK
        bigint category_id FK
    }
    menu_categories {
        bigint id PK
    }
    invoices {
        bigint id PK
        bigint visit_id FK, UK
        bigint voucher_id FK
    }
    invoice_items {
        bigint id PK
        bigint invoice_id FK
        bigint order_item_id FK, UK
    }
    vouchers {
        bigint id PK
    }
    dining_tables ||--o{ reservations : "table_id"
    dining_tables ||--o{ table_visits : "table_id"
    reservations o|--o| table_visits : "reservation_id"
    table_visits ||--o{ orders : "visit_id"
    orders ||--o{ order_items : "order_id"
    menu_categories ||--o{ menu_items : "category_id"
    menu_items ||--o{ order_items : "menu_item_id"
    table_visits ||--o| invoices : "visit_id"
    invoices ||--|{ invoice_items : "invoice_id"
    order_items ||--o| invoice_items : "order_item_id"
    vouchers o|--o{ invoices : "voucher_id"
```

**Hình 4.1.** Lược đồ quan hệ bàn, thực đơn, gọi món và hóa đơn.

```mermaid
erDiagram
    roles {
        varchar code PK
    }
    employees {
        bigint id PK
        varchar role_code FK
    }
    auth_sessions {
        uuid id PK
        bigint employee_id FK
    }
    ingredients {
        bigint id PK
        varchar code UK
    }
    stock_receipts {
        bigint id PK
        bigint created_by FK
    }
    stock_receipt_items {
        bigint receipt_id PK, FK
        bigint ingredient_id PK, FK
    }
    stock_issues {
        bigint id PK
        bigint created_by FK
    }
    stock_issue_items {
        bigint issue_id PK, FK
        bigint ingredient_id PK, FK
    }
    roles ||--o{ employees : "role_code"
    employees ||--o{ auth_sessions : "employee_id"
    employees ||--o{ stock_receipts : "created_by"
    employees ||--o{ stock_issues : "created_by"
    stock_receipts ||--|{ stock_receipt_items : "receipt_id"
    stock_issues ||--|{ stock_issue_items : "issue_id"
    ingredients ||--o{ stock_receipt_items : "ingredient_id"
    ingredients ||--o{ stock_issue_items : "ingredient_id"
```

**Hình 4.2.** Lược đồ quan hệ tài khoản và kho nguyên liệu.

| Khóa tham chiếu chéo hai sơ đồ | Quan hệ |
|---|---|
| `reservations.created_by`, `table_visits.opened_by`, `orders.created_by`, `invoices.paid_by` | Mỗi bản ghi nghiệp vụ tham chiếu đúng một `employees.id`. Một nhân viên có thể thực hiện nhiều bản ghi. |

### 4.2 Đặc tả dữ liệu

**Quy ước.** PK là khóa chính, FK là khóa ngoại, UQ là duy nhất, NN là bắt buộc, NULL là có thể bỏ trống. Các PK đơn `id` kiểu `bigint` dùng identity do PostgreSQL sinh. FK giữ lịch sử dùng `ON DELETE RESTRICT`. Các trường tên và mã bắt buộc được cắt khoảng trắng đầu/cuối và kiểm tra khác rỗng. Mã và tên đăng nhập được chuẩn hóa chữ hoa hoặc chữ thường nhất quán trước khi kiểm tra duy nhất. Mọi thời điểm lưu bằng `timestamptz`. Lịch và báo cáo hiển thị theo giờ Việt Nam (`Asia/Ho_Chi_Minh`). Số tiền lưu chính xác theo VNĐ bằng `numeric(...,0)`, số lượng kho dùng `numeric(14,3)`.

#### 4.2.1 Tài khoản và phiên truy cập

**`roles` — Vai trò nhân viên**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `code` | `varchar(16)` | PK, thuộc `MANAGER, WAITER, CHEF, CASHIER` | Mã vai trò cố định. |
| `name` | `varchar(60)` | NN, UQ | Tên hiển thị bằng tiếng Việt. |

**`employees` — Tài khoản nhân viên**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh nhân viên. |
| `username` | `varchar(60)` | NN, UQ | Tên đăng nhập chuẩn hóa chữ thường. |
| `password_hash` | `text` | NN | Chuỗi băm bcrypt. |
| `full_name` | `varchar(120)` | NN | Họ tên nhân viên. |
| `role_code` | `varchar(16)` | NN, FK → `roles.code` | Vai trò hiện hành. |
| `is_active` | `boolean` | NN, mặc định `true` | Cho phép đăng nhập và tiếp tục sử dụng phiên. |

**`auth_sessions` — Phiên truy cập**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `uuid` | PK, sinh ngẫu nhiên ở máy chủ | Mã phiên dùng trong JWT. |
| `employee_id` | `bigint` | NN, FK → `employees.id` | Chủ phiên. |
| `created_at` | `timestamptz` | NN, mặc định `now()` | Thời điểm cấp phiên. |
| `expires_at` | `timestamptz` | NN, bằng `created_at + interval '12 hours'` | Hạn phiên. |
| `revoked_at` | `timestamptz` | NULL, nếu có thì ≥ `created_at` | Thời điểm đăng xuất hoặc thu hồi. |

#### 4.2.2 Thực đơn

**`menu_categories` — Nhóm món**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh nhóm món. |
| `name` | `varchar(80)` | NN, UQ | Tên nhóm, ví dụ Khai vị hoặc Đồ uống. |

**`menu_items` — Món ăn**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh món. |
| `code` | `varchar(24)` | NN, UQ | Mã món. |
| `name` | `varchar(120)` | NN | Tên món. |
| `category_id` | `bigint` | NN, FK → `menu_categories.id` | Nhóm món. |
| `sale_price` | `numeric(14,0)` | NN, > 0 | Giá bán hiện hành. |
| `is_available` | `boolean` | NN, mặc định `true` | Có thể chọn cho lượt gọi mới. |
| `description` | `text` | NULL | Mô tả món. |
| `image_url` | `text` | NULL | Đường dẫn ảnh. Máy chủ kiểm tra loại tệp và giới hạn ảnh đã xử lý ở 2 MB. |

#### 4.2.3 Bàn, đặt bàn và lượt phục vụ

**`dining_tables` — Bàn ăn**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh bàn. |
| `table_number` | `varchar(16)` | NN, UQ | Số hoặc ký hiệu bàn hiển thị. |
| `capacity` | `integer` | NN, > 0 | Số chỗ ngồi. |
| `display_order` | `integer` | NN, ≥ 0, mặc định 0 | Thứ tự bố trí trong lưới, dùng số bàn để phân định khi trùng. |
| `status` | `varchar(16)` | NN, `AVAILABLE, OCCUPIED, CLEANING`, mặc định `AVAILABLE` | Trống, đang phục vụ hoặc chờ dọn. |

**`reservations` — Phiếu đặt bàn**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh phiếu. |
| `table_id` | `bigint` | NN, FK → `dining_tables.id` | Bàn được đặt. |
| `guest_name` | `varchar(120)` | NN | Tên người đặt. |
| `guest_phone` | `varchar(24)` | NN, số điện thoại hợp lệ | Chuỗi giữ số 0 ở đầu hoặc mã quốc gia. |
| `guest_count` | `integer` | NN, > 0, ≤ sức chứa bàn | Số khách đặt. |
| `starts_at` | `timestamptz` | NN | Giờ bắt đầu dự kiến. Khi tạo hoặc đổi lịch, máy chủ kiểm tra thời điểm hợp lệ. |
| `ends_at` | `timestamptz` | NN, > `starts_at` | Giờ kết thúc dự kiến. |
| `status` | `varchar(16)` | NN, `ACTIVE, SEATED, CANCELLED`, mặc định `ACTIVE` | Còn hiệu lực, đã nhận khách hoặc đã hủy. |
| `note` | `text` | NULL | Yêu cầu thêm của khách. |
| `created_by` | `bigint` | NN, FK → `employees.id` | Nhân viên lập phiếu. |
| `created_at` | `timestamptz` | NN, mặc định `now()` | Thời điểm lập phiếu. |

**`table_visits` — Lượt phục vụ tại bàn**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh lượt phục vụ. |
| `table_id` | `bigint` | NN, FK → `dining_tables.id` | Bàn sử dụng. |
| `reservation_id` | `bigint` | NULL, UQ, FK → `reservations.id` | Phiếu đặt nếu có. Phải thuộc cùng bàn. |
| `guest_count` | `integer` | NN, > 0, ≤ sức chứa lúc xếp bàn | Số khách thực tế dùng cho thống kê. |
| `opened_by` | `bigint` | NN, FK → `employees.id` | Nhân viên xếp khách và mở lượt. |
| `opened_at` | `timestamptz` | NN, mặc định `now()` | Thời điểm mở lượt. |
| `closed_at` | `timestamptz` | NULL, nếu có thì ≥ `opened_at` | Thời điểm kết thúc lượt khi thanh toán. NULL biểu thị lượt mở. |

Ràng buộc duy nhất có điều kiện trên `table_visits(table_id)` với `closed_at IS NULL` bảo đảm mỗi bàn có tối đa một lượt mở. Máy chủ mở lượt, chuyển bàn sang `OCCUPIED` và đánh dấu phiếu `SEATED` trong cùng giao dịch. Khi có lịch giữ bàn hiện hành, phục vụ xác nhận đúng phiếu trước khi xếp chỗ. Chỉ cho sửa hoặc hủy phiếu `ACTIVE` chưa hết hạn. Quản lý giảm sức chứa chỉ khi không làm vi phạm lịch đặt sắp tới hoặc lượt đang mở.

Đặt bàn dùng ràng buộc loại trừ GiST trên `table_id WITH =` và `tstzrange(starts_at, ends_at, '[)') WITH &&` cho các phiếu `ACTIVE` hoặc `SEATED`, với phần mở rộng `btree_gist` cho khóa bàn. Khoảng nửa mở cho phép lịch sau bắt đầu ngay lúc lịch trước kết thúc. Phiếu hủy giải phóng khung giờ. Phiếu đã nhận khách vẫn giữ khung giờ đã cam kết. Nếu khách còn ngồi quá giờ, trạng thái `OCCUPIED` vẫn ngăn việc xếp lượt mới.

#### 4.2.4 Gọi món và chế biến

**`orders` — Phiếu gọi món**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh phiếu. |
| `code` | `varchar(32)` | NN, UQ, máy chủ sinh | Mã phiếu hiển thị. |
| `visit_id` | `bigint` | NN, FK → `table_visits.id` | Lượt phục vụ. |
| `created_by` | `bigint` | NN, FK → `employees.id` | Nhân viên lập phiếu. |
| `created_at` | `timestamptz` | NN, mặc định `now()` | Giờ tạo. |
| `sent_at` | `timestamptz` | NULL, nếu có thì ≥ `created_at` | Giờ gửi bếp. NULL biểu thị phiếu nháp. |

**`order_items` — Dòng gọi món**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh dòng. |
| `order_id` | `bigint` | NN, FK → `orders.id` | Phiếu gọi món. |
| `menu_item_id` | `bigint` | NN, FK → `menu_items.id` | Món được gọi. |
| `item_name` | `varchar(120)` | NN | Tên món được ghi nhận lúc gọi. |
| `quantity` | `integer` | NN, > 0 | Số suất. |
| `unit_price` | `numeric(14,0)` | NN, > 0 | Đơn giá chốt khi máy chủ ghi nhận dòng gọi. |
| `note` | `text` | NULL | Ghi chú chế biến. |
| `status` | `varchar(16)` | NN, `DRAFT, QUEUED, COOKING, DONE, SERVED, CANCELLED`, mặc định `DRAFT` | Tiến độ theo từng dòng. |
| `version` | `integer` | NN, > 0, mặc định 1 | Tăng khi cập nhật để phát hiện thao tác trên dữ liệu cũ. |
| `updated_at` | `timestamptz` | NN, mặc định `now()` | Giờ cập nhật gần nhất do máy chủ ghi. |

Chỉ gửi phiếu nháp có ít nhất một dòng hợp lệ. Máy chủ kiểm tra tình trạng phục vụ của món khi chọn và gửi bếp. Khi gửi, ghi `sent_at` và chuyển các dòng nháp sang `QUEUED` trong cùng giao dịch. KDS xếp FIFO theo `sent_at`, sau đó theo ID phiếu và dòng. Phục vụ xác nhận đã trao đổi và được bếp đồng ý khi gửi lệnh sửa/hủy món đã gửi. Chỉnh sửa giữ nguyên giá đã chốt của món hiện tại. Đổi sang món khác được ghi nhận thành lượt gọi mới sau khi xử lý dòng cũ. Máy chủ từ chối ghi đè phiên bản cũ khi thao tác hủy và hoàn thành xảy ra đồng thời. Nếu lượt đã chốt với món còn chờ, KDS vẫn xử lý tiến độ và phục vụ vẫn xác nhận đã giao cho đúng lượt gốc. Sau khi chốt, máy chủ khóa số lượng, đơn giá, ghi chú và thao tác hủy của lượt.

#### 4.2.5 Thanh toán và hóa đơn

**`vouchers` — Mã giảm giá**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh chính sách theo mã. |
| `code` | `varchar(32)` | NN, UQ | Mã thu ngân nhập. |
| `discount_type` | `varchar(8)` | NN, `FIXED, PERCENT` | Giảm số tiền cố định hoặc phần trăm. |
| `discount_value` | `numeric(16,2)` | NN, > 0; nếu `PERCENT` thì ≤ 100, nếu `FIXED` thì nguyên VNĐ | Giá trị giảm. |
| `min_subtotal` | `numeric(18,0)` | NN, ≥ 0, mặc định 0 | Mức tiền hàng tối thiểu. |
| `valid_from` | `timestamptz` | NN | Giờ bắt đầu hiệu lực. |
| `valid_until` | `timestamptz` | NN, > `valid_from` | Giờ kết thúc hiệu lực, biên loại trừ. |
| `is_active` | `boolean` | NN, mặc định `true` | Mã đang được áp dụng. |

**`invoices` — Hóa đơn đã thanh toán**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh hóa đơn. |
| `code` | `varchar(32)` | NN, UQ, máy chủ sinh | Mã giao dịch dùng khi tra cứu và in. |
| `visit_id` | `bigint` | NN, UQ, FK → `table_visits.id` | Mỗi lượt có tối đa một hóa đơn. |
| `table_number` | `varchar(16)` | NN | Số bàn tại thời điểm chốt. |
| `voucher_id` | `bigint` | NULL, FK → `vouchers.id` | Mã giảm giá được sử dụng, nếu có. |
| `voucher_code` | `varchar(32)` | NULL, có giá trị khi có `voucher_id` | Mã giảm giá tại thời điểm chốt. |
| `subtotal` | `numeric(18,0)` | NN, ≥ 0 | Tổng tiền các dòng hóa đơn. |
| `discount_amount` | `numeric(18,0)` | NN, từ 0 đến `subtotal`, mặc định 0 | Số tiền giảm đã áp dụng. |
| `total_amount` | `numeric(18,0)` | NN, bằng `subtotal - discount_amount` | Số tiền phải thanh toán. |
| `payment_method` | `varchar(12)` | NN, `CASH, QR, CARD` | Tiền mặt, chuyển khoản QR hoặc thẻ. |
| `cash_received` | `numeric(18,0)` | NN khi `CASH`, ≥ `total_amount`; NULL cho QR/thẻ | Tiền khách đưa. Tiền thối tính bằng tiền khách đưa trừ tổng thanh toán. |
| `status` | `varchar(8)` | NN, mặc định và chỉ chấp nhận `PAID` | Xác nhận đã thanh toán. |
| `paid_at` | `timestamptz` | NN, máy chủ ghi | Thời điểm thanh toán để tổng hợp doanh thu. |
| `paid_by` | `bigint` | NN, FK → `employees.id` | Thu ngân xác nhận. |

**`invoice_items` — Dòng hóa đơn đã chốt**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh dòng hóa đơn. |
| `invoice_id` | `bigint` | NN, FK → `invoices.id` | Hóa đơn chứa dòng. |
| `order_item_id` | `bigint` | NN, UQ, FK → `order_items.id` | Dòng gọi món gốc thuộc cùng lượt phục vụ, còn hiệu lực khi chốt. |
| `item_name` | `varchar(120)` | NN | Tên món lấy từ dòng gọi món. |
| `quantity` | `integer` | NN, > 0 | Số suất tại thời điểm chốt. |
| `unit_price` | `numeric(14,0)` | NN, > 0 | Đơn giá đã chốt khi gọi. |

**Cách tính.** Tiền hàng = Σ (số lượng × đơn giá chốt) của các dòng đã gửi và chưa hủy. Tổng thanh toán = tiền hàng − số tiền giảm. Máy chủ áp dụng tối đa một mã hợp lệ cho hóa đơn, hoặc một mức giảm theo chính sách nhà hàng. Số giảm làm tròn đến đồng. Khoản giảm theo mã cố định được giới hạn bằng tiền hàng. Khoản giảm nhập theo chính sách phải nằm trong khoảng từ 0 đến tiền hàng. Mã được kiểm tra lại tại lúc chốt. Phương thức QR/thẻ ghi nhận cách khách đã trả theo xác nhận của thu ngân.

**Giao dịch xác nhận.** Máy chủ khóa bàn rồi khóa lượt phục vụ, kiểm tra hóa đơn đã tồn tại, trạng thái bàn và các dòng món. Nếu còn món nháp có nội dung, thu ngân yêu cầu phục vụ gửi hoặc bỏ trước khi chốt. Nếu còn món đang chờ hoặc đang chế biến, POS hiển thị cảnh báo và yêu cầu thu ngân xác nhận rõ theo UC06. Máy chủ tính lại hóa đơn và đối chiếu với bản xem trước mà thu ngân đã xác nhận. Khi dữ liệu tính tiền thay đổi, máy chủ yêu cầu xem lại tổng mới. Nếu hợp lệ, một giao dịch lưu hóa đơn và chi tiết, đóng lượt và chuyển bàn sang `CLEANING`. Việc dọn bàn kiểm tra dưới khóa bàn rằng lượt đã kết thúc và các món đã được giao hoặc xử lý xong. Khóa duy nhất trên `visit_id` chống thanh toán hai lần. Đề nghị gửi lại sau lỗi mạng trả hóa đơn đã chốt của lượt nếu trùng thông tin xác nhận, hoặc báo xung đột nếu thông tin khác. Tầng nghiệp vụ và quyền ghi cơ sở dữ liệu chặn sửa/xóa hóa đơn đã thanh toán. Lỗi in được xử lý bằng in lại từ hóa đơn lưu sẵn.

#### 4.2.6 Kho nguyên liệu

**`ingredients` — Danh mục và tồn nguyên liệu**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh nguyên liệu. |
| `code` | `varchar(24)` | NN, UQ | Mã nguyên liệu. |
| `name` | `varchar(120)` | NN | Tên nguyên liệu. |
| `unit` | `varchar(24)` | NN | Đơn vị tính, ví dụ kg, lít hoặc hộp. |
| `stock_qty` | `numeric(14,3)` | NN, ≥ 0, mặc định 0 | Số lượng khả dụng. |
| `safety_qty` | `numeric(14,3)` | NN, ≥ 0, mặc định 0 | Ngưỡng cảnh báo tồn thấp. |

**`stock_receipts` — Phiếu nhập kho**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh phiếu nhập. |
| `code` | `varchar(32)` | NN, UQ, máy chủ sinh dạng `PNK-…` | Mã phiếu hiển thị. |
| `request_id` | `uuid` | NN, UQ | Mã yêu cầu lưu phiếu để nhận diện lần gửi lại. |
| `created_at` | `timestamptz` | NN, mặc định `now()` | Giờ ghi nhận nhập. |
| `created_by` | `bigint` | NN, FK → `employees.id`, vai trò Quản lý lúc lập | Người lập phiếu. |
| `supplier_name` | `varchar(160)` | NN | Tên nhà cung cấp hoặc nguồn nhập khi điều chỉnh kiểm kê. |
| `note` | `text` | NULL | Ghi chú hoặc lý do nhập. |

**`stock_receipt_items` — Dòng phiếu nhập**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `receipt_id` | `bigint` | PK ghép, FK → `stock_receipts.id` | Phiếu nhập. |
| `ingredient_id` | `bigint` | PK ghép, FK → `ingredients.id` | Nguyên liệu nhập, mỗi loại xuất hiện một lần trên phiếu. |
| `quantity` | `numeric(14,3)` | NN, > 0 | Số lượng nhập theo đơn vị chuẩn. |
| `unit_cost` | `numeric(14,0)` | NN, ≥ 0 | Đơn giá nhập theo VNĐ trên một đơn vị nguyên liệu. |

**`stock_issues` — Phiếu xuất kho**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `id` | `bigint` | PK | Định danh phiếu xuất. |
| `code` | `varchar(32)` | NN, UQ, máy chủ sinh dạng `PXK-…` | Mã phiếu hiển thị. |
| `request_id` | `uuid` | NN, UQ | Mã yêu cầu lưu phiếu để nhận diện lần gửi lại. |
| `created_at` | `timestamptz` | NN, mặc định `now()` | Giờ ghi nhận xuất. |
| `created_by` | `bigint` | NN, FK → `employees.id`, vai trò Bếp/Pha chế hoặc Quản lý lúc lập | Người lập phiếu. |
| `reason` | `text` | NN, khác rỗng | Lý do xuất nguyên liệu. |

**`stock_issue_items` — Dòng phiếu xuất**

| Cột | Kiểu PostgreSQL | Ràng buộc | Diễn giải |
|---|---|---|---|
| `issue_id` | `bigint` | PK ghép, FK → `stock_issues.id` | Phiếu xuất. |
| `ingredient_id` | `bigint` | PK ghép, FK → `ingredients.id` | Nguyên liệu xuất, mỗi loại xuất hiện một lần trên phiếu. |
| `quantity` | `numeric(14,3)` | NN, > 0 | Số lượng xuất theo đơn vị chuẩn. |

**Giao dịch kho.** Phiếu có ít nhất một dòng. Service khóa các nguyên liệu theo thứ tự ID để các giao dịch giữ khóa nhất quán, kiểm tra số tồn mới nhất, rồi ghi phiếu và cập nhật toàn bộ số tồn. Nếu có một dòng xuất vượt tồn, toàn bộ giao dịch được hoàn tác. Công thức đối chiếu là **tồn = tổng số lượng nhập − tổng số lượng xuất**. Cảnh báo hiển thị khi `stock_qty ≤ safety_qty` theo UC07. Sau khi nguyên liệu đã phát sinh giao dịch, đơn vị tính được giữ cố định để đối chiếu lịch sử. Kiểm kê hiển thị **chênh lệch = số đếm thực tế − số tồn hệ thống** và ghi nhận điều chỉnh qua phiếu nhập hoặc xuất. Mỗi yêu cầu lập phiếu mang UUID do giao diện giữ đến khi nhận được kết quả. Khi nhận lại cùng UUID, máy chủ trả phiếu đã ghi nếu nội dung trùng, hoặc báo xung đột nếu nội dung khác. Số tồn thay đổi theo phiếu kho, độc lập với phiếu gọi món.

#### 4.2.7 Tra cứu, chỉ mục và báo cáo

| Nhu cầu | Chỉ mục hoặc cách tính |
|---|---|
| Lịch đặt theo bàn | B-tree `reservations(table_id, starts_at)` để tra cứu lịch và GiST để chống trùng khung giờ. |
| Tìm thực đơn và nhận món | Chỉ mục theo nhóm/trạng thái thực đơn. Lọc KDS từ `orders(sent_at, id)` và `order_items(order_id, status)`. |
| Tra hóa đơn và doanh thu | Chỉ mục `invoices(paid_at, id)`. Tra mã qua UQ. Kỳ báo cáo lọc `paid_at` theo khoảng nửa mở `[từ, đến)`. |
| Tổng doanh thu và số hóa đơn | Cộng `total_amount` và đếm hóa đơn `PAID` trong kỳ. Thời gian nhóm theo ngày, tuần hoặc tháng theo giờ Việt Nam. |
| Món bán chạy và lượt khách | Cộng `invoice_items.quantity` theo `order_items.menu_item_id` trong tập hóa đơn kỳ báo cáo. Tổng số khách dùng `table_visits.guest_count` theo từng lượt đã thanh toán, mỗi lượt tính một lần. Số bàn đang phục vụ lấy từ `dining_tables.status`. |
| Giờ cao điểm | Đếm lượt mở theo giờ địa phương dựa trên `table_visits.opened_at`. Tách khỏi chỉ tiêu doanh thu phân theo thời điểm thanh toán. |
| Tra lịch sử nguyên liệu | Chỉ mục `stock_receipt_items(ingredient_id, receipt_id)` và `stock_issue_items(ingredient_id, issue_id)` hỗ trợ truy vết từ nguyên liệu về phiếu. |

Các nhóm món, tài khoản, hóa đơn và kho được biểu diễn bằng các bảng danh mục, đầu phiếu và chi tiết. Tên món, số bàn, mã giảm giá và tiền đã chốt trên hóa đơn là dữ liệu lịch sử tại thời điểm giao dịch. Tồn khả dụng được lưu để kiểm tra đồng thời và có thể đối chiếu lại từ sổ nhập/xuất.

## 5. Thiết kế giao diện người dùng

### 5.1 Điều hướng và bố cục

Sau khi đăng nhập, máy chủ trả vai trò của tài khoản. Giao diện mở màn hình làm việc tương ứng và chỉ hiển thị các mục có quyền truy cập. Trên màn hình đăng nhập, bộ chọn vai trò trong bản mẫu dùng để chọn ngữ cảnh hiển thị. Quyền thao tác lấy từ tài khoản đã xác thực. [Bản mẫu Figma RestoHub](https://ink-ritzy-91456292.figma.site)

| Màn hình | Người dùng và thiết bị | Bố cục | Thao tác chính / Use Case |
|---|---|---|---|
| Đăng nhập | Nhân viên, mọi thiết bị | Form tên đăng nhập, mật khẩu và thông báo lỗi cạnh trường nhập. | Đăng nhập, vào phân hệ theo vai trò, đăng xuất từ menu tài khoản. **UC01** |
| Quản lý tài khoản | Quản lý, desktop | Lưới tên đăng nhập, họ tên, vai trò, trạng thái. Form thêm/sửa bên cạnh. | Tạo tài khoản, đổi vai trò, ngừng sử dụng. **FR-AUTH-02** |
| Tổng quan và báo cáo | Quản lý, desktop hoặc tablet | Bộ lọc ngày/tuần/tháng, thẻ chỉ tiêu, biểu đồ doanh thu, bảng món bán chạy. | Chọn kỳ, xem chi tiết, xuất Excel/PDF. **UC08** |
| Thực đơn | Quản lý, desktop | Tìm theo mã/tên, lọc nhóm và trạng thái, lưới món, form có trường giá và ảnh. | Thêm, sửa, đổi trạng thái phục vụ. **UC02** |
| Sơ đồ bàn và lịch đặt | Phục vụ, điện thoại. Quản lý cấu hình trên desktop. | Lưới bàn, số chỗ, trạng thái bằng màu kèm chữ. Màn hình chi tiết hiển thị lịch đặt, thông tin lượt hiện tại và hành động hợp lệ. | Tạo/sửa/hủy phiếu đặt, xếp khách, xác nhận đã dọn xong. Quản lý thêm/sửa số bàn, số chỗ và thứ tự. **UC03** |
| Ghi món | Phục vụ, điện thoại | Đầu màn hình giữ số bàn. Thực đơn theo nhóm, tìm món, nút tăng/giảm số lượng và ghi chú. Khay tóm tắt đặt nút gửi ở vị trí dễ thao tác. | Gửi bếp, gọi thêm, sửa/hủy theo quy tắc, theo dõi tiến độ, xác nhận đã phục vụ. **UC04–05** |
| Màn hình bếp KDS | Bếp/Pha chế, tablet | Thẻ FIFO có số bàn, món, số lượng, thời gian chờ và ghi chú. Chữ lớn, tương phản cao, âm báo cho phiếu mới. | Bắt đầu chế biến, hoàn thành, báo hết món, mở nhanh phiếu xuất kho. **UC05, UC07** |
| Thu ngân POS | Thu ngân, desktop | Bàn đang phục vụ ở trái. Chi tiết món, số lượng, đơn giá và tiền món ở giữa. Giảm giá, phương thức, tiền khách đưa, tiền thối và tổng thanh toán ở khối xác nhận. | Xem trước, xác nhận thanh toán, in, tra cứu và in lại. **UC06** |
| Kho nguyên liệu | Quản lý trên desktop, Bếp trên tablet | Lưới mã, tên, đơn vị, tồn, ngưỡng, cảnh báo. Form nhập/xuất có đầu phiếu và lưới dòng nguyên liệu. | Quản lý danh mục, nhập kho, xem lịch sử và đối chiếu kiểm kê. Quản lý hoặc Bếp lập phiếu xuất. **UC07** |

### 5.2 Hiển thị dữ liệu và phản hồi thao tác

- **Bảng dữ liệu trên web.** Dùng lưới React cho thực đơn, tài khoản, phiếu kho, hóa đơn và báo cáo. Mỗi hàng có mã hoặc tên để nhận diện. Cột số lượng và số tiền căn phải, kèm đơn vị. Danh sách dài hỗ trợ lọc và phân trang. Trên điện thoại, danh sách ưu tiên số bàn, tên món, số lượng và nút thao tác, phần còn lại mở trong chi tiết.
- **Trạng thái bàn.** Xanh lá = Trống, đỏ = Đang phục vụ, vàng = Chờ dọn, cam = Đã đặt trước. Văn bản trạng thái đi cùng màu. Khi bàn đang phục vụ hoặc chờ dọn, thông tin đặt sắp tới hiển thị riêng trong chi tiết bàn.
- **Kết quả và lỗi.** Biểu mẫu giữ phần đã nhập khi bị từ chối và nêu trường cần sửa. Với lịch trùng, hiển thị khung giờ xung đột. Với xuất vượt tồn, hiển thị số tồn khả dụng của nguyên liệu đó. Báo cáo kỳ rỗng hiển thị giá trị 0 và thông báo không có giao dịch.
- **Mất kết nối.** KDS và màn hình phục vụ hiển thị trạng thái kết nối lại, rồi nạp dữ liệu mới từ máy chủ. Nút ghi dữ liệu hiển thị trạng thái đang xử lý để hạn chế bấm lặp. POS xác nhận giờ chốt và mã hóa đơn ngay khi thanh toán thành công. Nếu lỗi in, hiển thị riêng nút **In lại**.
- **Thiết bị nghiệm thu.** Kiểm tra sơ đồ bàn và gọi món ở 390 × 844, KDS ở 1024 × 768, POS và giao diện quản lý ở 1440 × 900. Tại các kích thước này, nhân viên phải đọc được nội dung, nhập được dữ liệu và sử dụng được hành động chính theo NFR-05.

## 6. Tài liệu tham chiếu

| Tài liệu | Nội dung được sử dụng |
|---|---|
| `PROPOSAL.md` — Project Proposal, Nhóm 7 | Mục 1 về thành viên. Mục 2 và 3 về phạm vi, quy định nghiệp vụ và kiến trúc ba tầng. Mục 4 về thiết kế và triển khai. |
| `analysis.md` — Tài liệu phân tích yêu cầu | Mục 3 về FR/NFR. Mục 4 về UC01–UC08, ngoại lệ và điều kiện xử lý. Mục 5 về bản mẫu, thiết bị và bố cục màn hình. |
