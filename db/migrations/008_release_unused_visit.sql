-- Keep unpaid releases separate from checkout while retaining the original visit.
ALTER TABLE table_visits
    ADD COLUMN released_by bigint REFERENCES employees,
    ADD COLUMN release_reason varchar(500),
    ADD CONSTRAINT table_visits_release_audit CHECK (
        (released_by IS NULL AND release_reason IS NULL)
        OR (released_by IS NOT NULL AND release_reason IS NOT NULL
            AND closed_at IS NOT NULL AND length(btrim(release_reason)) BETWEEN 1 AND 500)
    );
