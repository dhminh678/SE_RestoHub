-- Stock revisions detect movements even if the balance later returns to its old value.
ALTER TABLE ingredients ADD COLUMN stock_version bigint NOT NULL DEFAULT 0 CHECK (stock_version >= 0);
CREATE FUNCTION track_ingredient_stock_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.stock_qty IS DISTINCT FROM OLD.stock_qty OR NEW.unit IS DISTINCT FROM OLD.unit
       OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
        NEW.stock_version := OLD.stock_version + 1;
    ELSE
        NEW.stock_version := OLD.stock_version;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER ingredient_stock_version BEFORE UPDATE ON ingredients
    FOR EACH ROW EXECUTE FUNCTION track_ingredient_stock_version();

CREATE TABLE stock_counts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code varchar(32) NOT NULL UNIQUE,
    request_id uuid NOT NULL UNIQUE,
    request_payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by bigint NOT NULL REFERENCES employees,
    note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
    status varchar(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','CONFIRMED')),
    version integer NOT NULL DEFAULT 1 CHECK (version > 0),
    confirmed_at timestamptz,
    confirmed_by bigint REFERENCES employees,
    confirm_request_id uuid UNIQUE,
    CHECK ((status='DRAFT' AND confirmed_at IS NULL AND confirmed_by IS NULL AND confirm_request_id IS NULL)
        OR (status='CONFIRMED' AND confirmed_at IS NOT NULL AND confirmed_by IS NOT NULL AND confirm_request_id IS NOT NULL))
);
CREATE TABLE stock_count_items (
    count_id bigint NOT NULL REFERENCES stock_counts,
    ingredient_id bigint NOT NULL REFERENCES ingredients,
    ingredient_code varchar(24) NOT NULL,
    ingredient_name varchar(120) NOT NULL,
    unit varchar(24) NOT NULL,
    expected_qty numeric(14,3) NOT NULL CHECK (expected_qty >= 0),
    actual_qty numeric(14,3) NOT NULL CHECK (actual_qty >= 0),
    difference_qty numeric(14,3) GENERATED ALWAYS AS (actual_qty - expected_qty) STORED,
    stock_version bigint NOT NULL CHECK (stock_version >= 0),
    reason varchar(500) NOT NULL DEFAULT '',
    PRIMARY KEY (count_id,ingredient_id)
);
CREATE INDEX stock_count_items_ingredient ON stock_count_items(ingredient_id,count_id);

CREATE FUNCTION protect_confirmed_stock_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status='CONFIRMED' THEN
        RAISE EXCEPTION 'Phiếu kiểm kê đã xác nhận không được thay đổi' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER stock_counts_immutable BEFORE UPDATE OR DELETE ON stock_counts
    FOR EACH ROW EXECUTE FUNCTION protect_confirmed_stock_count();

CREATE FUNCTION protect_confirmed_stock_count_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE count_ids bigint[];
BEGIN
    IF TG_OP='INSERT' THEN count_ids := ARRAY[NEW.count_id];
    ELSIF TG_OP='DELETE' THEN count_ids := ARRAY[OLD.count_id];
    ELSE count_ids := ARRAY[OLD.count_id,NEW.count_id]; END IF;
    PERFORM id FROM stock_counts WHERE id=ANY(count_ids) ORDER BY id FOR SHARE;
    IF EXISTS (SELECT 1 FROM stock_counts WHERE id=ANY(count_ids) AND status='CONFIRMED') THEN
        RAISE EXCEPTION 'Chi tiết kiểm kê đã xác nhận không được thay đổi' USING ERRCODE='23514';
    END IF;
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER stock_count_items_immutable BEFORE INSERT OR UPDATE OR DELETE ON stock_count_items
    FOR EACH ROW EXECUTE FUNCTION protect_confirmed_stock_count_items();
