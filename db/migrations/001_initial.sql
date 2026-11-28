CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE roles (
    code varchar(16) PRIMARY KEY CHECK (code IN ('MANAGER','WAITER','CHEF','CASHIER')),
    name varchar(60) NOT NULL UNIQUE
);
INSERT INTO roles VALUES
    ('MANAGER','Quản lý'), ('WAITER','Phục vụ'), ('CHEF','Bếp / Pha chế'), ('CASHIER','Thu ngân');

CREATE TABLE employees (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username varchar(60) NOT NULL UNIQUE CHECK (username = lower(btrim(username)) AND username <> ''),
    password_hash text NOT NULL,
    full_name varchar(120) NOT NULL CHECK (btrim(full_name) <> ''),
    role_code varchar(16) NOT NULL REFERENCES roles,
    is_active boolean NOT NULL DEFAULT true
);
CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY,
    employee_id bigint NOT NULL REFERENCES employees,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL CHECK (expires_at = created_at + interval '12 hours'),
    revoked_at timestamptz CHECK (revoked_at >= created_at)
);
CREATE INDEX ON auth_sessions (employee_id);

CREATE TABLE menu_categories (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(80) NOT NULL UNIQUE CHECK (btrim(name) <> '')
);
CREATE TABLE menu_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(24) NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    name varchar(120) NOT NULL CHECK (btrim(name) <> ''),
    category_id bigint NOT NULL REFERENCES menu_categories,
    sale_price numeric(14,0) NOT NULL CHECK (sale_price > 0),
    is_available boolean NOT NULL DEFAULT true,
    description text,
    image_url text
);
CREATE INDEX ON menu_items (category_id, is_available);

CREATE TABLE dining_tables (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_number varchar(16) NOT NULL UNIQUE CHECK (btrim(table_number) <> ''),
    capacity integer NOT NULL CHECK (capacity > 0),
    display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
    status varchar(16) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE','OCCUPIED','CLEANING'))
);
CREATE TABLE reservations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_id bigint NOT NULL REFERENCES dining_tables,
    guest_name varchar(120) NOT NULL CHECK (btrim(guest_name) <> ''),
    guest_phone varchar(24) NOT NULL,
    guest_count integer NOT NULL CHECK (guest_count > 0),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    status varchar(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SEATED','CANCELLED')),
    note text,
    created_by bigint NOT NULL REFERENCES employees,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, table_id),
    EXCLUDE USING gist (table_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
        WHERE (status IN ('ACTIVE','SEATED'))
);
CREATE INDEX ON reservations (table_id, starts_at);

CREATE TABLE table_visits (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    table_id bigint NOT NULL REFERENCES dining_tables,
    reservation_id bigint UNIQUE,
    guest_count integer NOT NULL CHECK (guest_count > 0),
    opened_by bigint NOT NULL REFERENCES employees,
    opened_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz CHECK (closed_at >= opened_at),
    FOREIGN KEY (reservation_id, table_id) REFERENCES reservations (id, table_id)
);
CREATE UNIQUE INDEX ON table_visits (table_id) WHERE closed_at IS NULL;
CREATE INDEX ON table_visits (opened_at);

CREATE TABLE orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    request_id uuid NOT NULL UNIQUE,
    request_hash char(64) NOT NULL,
    visit_id bigint NOT NULL REFERENCES table_visits,
    created_by bigint NOT NULL REFERENCES employees,
    created_at timestamptz NOT NULL DEFAULT now(),
    sent_at timestamptz CHECK (sent_at >= created_at)
);
CREATE INDEX ON orders (visit_id);
CREATE INDEX ON orders (sent_at, id) WHERE sent_at IS NOT NULL;
CREATE TABLE order_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES orders,
    menu_item_id bigint NOT NULL REFERENCES menu_items,
    item_name varchar(120) NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,0) NOT NULL CHECK (unit_price > 0),
    note text,
    status varchar(16) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT','QUEUED','COOKING','DONE','SERVED','CANCELLED')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON order_items (order_id, status);

CREATE TABLE vouchers (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    discount_type varchar(8) NOT NULL CHECK (discount_type IN ('FIXED','PERCENT')),
    discount_value numeric(16,2) NOT NULL CHECK (discount_value > 0),
    min_subtotal numeric(18,0) NOT NULL DEFAULT 0 CHECK (min_subtotal >= 0),
    valid_from timestamptz NOT NULL,
    valid_until timestamptz NOT NULL CHECK (valid_until > valid_from),
    is_active boolean NOT NULL DEFAULT true,
    CHECK ((discount_type = 'PERCENT' AND discount_value <= 100)
        OR (discount_type = 'FIXED' AND discount_value = trunc(discount_value)))
);

CREATE TABLE invoices (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    visit_id bigint NOT NULL UNIQUE REFERENCES table_visits,
    table_number varchar(16) NOT NULL,
    voucher_id bigint REFERENCES vouchers,
    voucher_code varchar(32),
    subtotal numeric(18,0) NOT NULL CHECK (subtotal >= 0),
    discount_amount numeric(18,0) NOT NULL DEFAULT 0 CHECK (discount_amount BETWEEN 0 AND subtotal),
    total_amount numeric(18,0) GENERATED ALWAYS AS (subtotal - discount_amount) STORED,
    payment_method varchar(12) NOT NULL CHECK (payment_method IN ('CASH','QR','CARD')),
    cash_received numeric(18,0),
    status varchar(8) NOT NULL DEFAULT 'PAID' CHECK (status = 'PAID'),
    paid_at timestamptz NOT NULL DEFAULT now(),
    paid_by bigint NOT NULL REFERENCES employees,
    checkout_request_id uuid NOT NULL UNIQUE,
    quote_key char(64) NOT NULL,
    CHECK ((voucher_id IS NULL) = (voucher_code IS NULL)),
    CHECK ((payment_method = 'CASH' AND cash_received IS NOT NULL AND cash_received >= subtotal - discount_amount)
        OR (payment_method <> 'CASH' AND cash_received IS NULL))
);
CREATE INDEX ON invoices (paid_at, id);
CREATE TABLE invoice_items (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    invoice_id bigint NOT NULL REFERENCES invoices,
    order_item_id bigint NOT NULL UNIQUE REFERENCES order_items,
    item_name varchar(120) NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,0) NOT NULL CHECK (unit_price > 0)
);

CREATE FUNCTION reject_invoice_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Hóa đơn đã chốt' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER invoices_immutable BEFORE UPDATE OR DELETE ON invoices
    FOR EACH ROW EXECUTE FUNCTION reject_invoice_mutation();
CREATE TRIGGER invoice_items_immutable BEFORE UPDATE OR DELETE ON invoice_items
    FOR EACH ROW EXECUTE FUNCTION reject_invoice_mutation();

CREATE TABLE ingredients (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(24) NOT NULL UNIQUE CHECK (btrim(code) <> ''),
    name varchar(120) NOT NULL CHECK (btrim(name) <> ''),
    unit varchar(24) NOT NULL CHECK (btrim(unit) <> ''),
    stock_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
    safety_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (safety_qty >= 0)
);
CREATE TABLE stock_receipts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    request_id uuid NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by bigint NOT NULL REFERENCES employees,
    supplier_name varchar(160) NOT NULL CHECK (btrim(supplier_name) <> ''),
    note text
);
CREATE TABLE stock_receipt_items (
    receipt_id bigint NOT NULL REFERENCES stock_receipts,
    ingredient_id bigint NOT NULL REFERENCES ingredients,
    quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
    unit_cost numeric(14,0) NOT NULL CHECK (unit_cost >= 0),
    PRIMARY KEY (receipt_id, ingredient_id)
);
CREATE INDEX ON stock_receipt_items (ingredient_id, receipt_id);
CREATE TABLE stock_issues (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    request_id uuid NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by bigint NOT NULL REFERENCES employees,
    reason text NOT NULL CHECK (btrim(reason) <> '')
);
CREATE TABLE stock_issue_items (
    issue_id bigint NOT NULL REFERENCES stock_issues,
    ingredient_id bigint NOT NULL REFERENCES ingredients,
    quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (issue_id, ingredient_id)
);
CREATE INDEX ON stock_issue_items (ingredient_id, issue_id);
