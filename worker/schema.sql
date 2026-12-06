-- One row per market-traded material: its price history (a JSON array of
-- [date, price, source] tuples) and the result of its last refresh. A run
-- reads and writes only the rows of the materials it refreshes.
CREATE TABLE IF NOT EXISTS series (
  material_id TEXT PRIMARY KEY,
  tuples TEXT NOT NULL,
  refreshed_at TEXT NOT NULL,
  ok INTEGER NOT NULL,
  price_usd REAL,
  error TEXT
);

-- One row per refresh run, kept for 30 days, for checking on the cron.
CREATE TABLE IF NOT EXISTS runs (
  started_at TEXT PRIMARY KEY,
  finished_at TEXT NOT NULL,
  ok INTEGER NOT NULL,
  failed INTEGER NOT NULL,
  errors TEXT NOT NULL
);
