-- "Get new tours by email": asked once per device, after choosing a language. Optional.
-- Used only for occasional emails about new tours and StoryStep news; shown on /admin/feedback.

CREATE TABLE IF NOT EXISTS email_signups (
  -- Lower-cased, so the same address signed up twice counts once.
  email TEXT PRIMARY KEY,
  -- The language they chose, so emails can be written in it.
  language TEXT NOT NULL,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS email_signups_received ON email_signups (received_at);
