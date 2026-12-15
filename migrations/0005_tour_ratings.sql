-- Mid-tour feedback became a 1 to 5 star rating (it was thumbs up or down, in
-- tour_feedback, which is no longer used). One anonymous row per tour run.

CREATE TABLE IF NOT EXISTS tour_ratings (
  -- The primary key is what stops a rating sent twice from counting twice.
  run_id TEXT PRIMARY KEY,
  tour TEXT NOT NULL,
  tour_name TEXT NOT NULL,
  city TEXT NOT NULL,
  stop INTEGER NOT NULL,
  -- 1 to 5 stars, or NULL if they skipped it.
  rating INTEGER CHECK (rating IS NULL OR rating IN (1, 2, 3, 4, 5)),
  -- When it was given, and when it reached the server (later if the phone was offline).
  at INTEGER NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tour_ratings_at ON tour_ratings (at);
CREATE INDEX IF NOT EXISTS tour_ratings_received ON tour_ratings (received_at);
