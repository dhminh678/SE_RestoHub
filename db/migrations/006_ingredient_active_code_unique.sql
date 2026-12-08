-- Codes may be reused after soft deletion; keep historical rows and their IDs intact.
-- Follow 005 rather than editing it because existing databases may have applied 005.
ALTER TABLE ingredients DROP CONSTRAINT ingredients_code_key;
DROP INDEX ingredients_active_code;
CREATE UNIQUE INDEX ingredients_active_code ON ingredients(code) WHERE deleted_at IS NULL;
