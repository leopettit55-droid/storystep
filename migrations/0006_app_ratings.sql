-- "Rate our app": 1 to 5 stars, asked once per device after 30 seconds on StoryStep.
-- Anonymous: a random code made on the device, never an account, name or location.

CREATE TABLE IF NOT EXISTS app_ratings (
  -- The primary key is what stops a rating sent twice from counting twice.
  id TEXT PRIMARY KEY,
  -- 1 to 5 stars, or NULL if they skipped it.
  rating INTEGER CHECK (rating IS NULL OR rating IN (1, 2, 3, 4, 5)),
  -- When it was given, and when it reached the server (later if the phone was offline).
  at INTEGER NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS app_ratings_at ON app_ratings (at);
CREATE INDEX IF NOT EXISTS app_ratings_received ON app_ratings (received_at);
