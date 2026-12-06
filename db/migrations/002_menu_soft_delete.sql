ALTER TABLE menu_categories ADD COLUMN deleted_at timestamptz;
ALTER TABLE menu_items ADD COLUMN deleted_at timestamptz;
