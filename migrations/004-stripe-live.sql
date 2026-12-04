-- The app applies this only when the livemode column is absent.
-- Existing rows are sandbox tips. Do not rerun manually after it exists.
ALTER TABLE tips ADD COLUMN livemode TINYINT NOT NULL DEFAULT 0;
