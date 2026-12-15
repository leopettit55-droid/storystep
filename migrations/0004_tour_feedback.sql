-- Mid-tour feedback: "Enjoying the tour so far?", one row per tour run.
-- Anonymous: run_id is random and isn't linked to an account. No names, emails or locations.

CREATE TABLE IF NOT EXISTS tour_feedback (
  -- The primary key is what stops an answer sent twice from counting twice.
  run_id TEXT PRIMARY KEY,
  tour TEXT NOT NULL,
  tour_name TEXT NOT NULL,
  city TEXT NOT NULL,
  stop INTEGER NOT NULL,
  answer TEXT NOT NULL CHECK (answer IN ('up', 'down', 'skipped')),
  -- When it was answered, and when it reached the server (later if the phone was offline).
  at INTEGER NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tour_feedback_at ON tour_feedback (at);
CREATE INDEX IF NOT EXISTS tour_feedback_received ON tour_feedback (received_at);

-- Wrong passwords on the private feedback page, to stop guessing. who is a
-- scrambled code, not an address; rows are deleted after 15 minutes.
CREATE TABLE IF NOT EXISTS feedback_login_failures (
  who TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_login_failures_who ON feedback_login_failures (who, at);
