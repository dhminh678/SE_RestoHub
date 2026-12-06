ALTER TABLE table_visits
  ADD COLUMN closed_by bigint REFERENCES employees(id),
  ADD COLUMN close_reason text;

ALTER TABLE table_visits
  ADD CONSTRAINT table_visits_close_reason_check
  CHECK (close_reason IS NULL OR btrim(close_reason) <> '');
