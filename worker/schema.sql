-- The whole price file (the PriceFile JSON the website reads) as one row:
-- each run reads it, merges the new closes in, and writes it back.
CREATE TABLE IF NOT EXISTS snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT NOT NULL,
  generated_at TEXT NOT NULL
);

-- One row per refresh run, kept for 30 days, for checking on the cron.
CREATE TABLE IF NOT EXISTS runs (
  started_at TEXT PRIMARY KEY,
  finished_at TEXT NOT NULL,
  ok INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  errors TEXT NOT NULL
);
