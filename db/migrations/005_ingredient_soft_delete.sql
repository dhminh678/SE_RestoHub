-- Keep stock history and existing quantities/units/costs intact.
ALTER TABLE ingredients ADD COLUMN deleted_at timestamptz;
CREATE INDEX ingredients_active_code ON ingredients(code) WHERE deleted_at IS NULL;
