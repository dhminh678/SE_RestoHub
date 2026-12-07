ALTER TABLE order_items
    ADD COLUMN cancel_reason text;

ALTER TABLE order_items
    ADD CONSTRAINT order_items_cancel_reason_check
    CHECK (cancel_reason IS NULL OR btrim(cancel_reason) <> '');
