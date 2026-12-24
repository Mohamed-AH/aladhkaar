-- Contact form messages. Run once:  npx wrangler d1 execute aladhkaar --remote --file=schema.sql
CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,           -- milliseconds since 1970
  type       TEXT    NOT NULL,           -- dhikr | idea | problem | other
  name       TEXT,
  email      TEXT,
  message    TEXT    NOT NULL,
  lang       TEXT,
  country    TEXT,
  ip_hash    TEXT,                       -- salted hash, only used for rate limiting
  status     TEXT    NOT NULL DEFAULT 'new'  -- new | done | spam
);
CREATE INDEX IF NOT EXISTS idx_messages_status ON messages (status, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_ip ON messages (ip_hash, created_at);

-- Short share links: aladhkaar.com/c/<id>
CREATE TABLE IF NOT EXISTS shares (
  id         TEXT PRIMARY KEY,
  card       TEXT NOT NULL,              -- the card design as JSON
  created_at INTEGER NOT NULL,
  opens      INTEGER NOT NULL DEFAULT 0
);

-- Rate limits and inbox lockouts (the site also creates this table on first use).
CREATE TABLE IF NOT EXISTS hits (bucket TEXT NOT NULL, visitor TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_hits ON hits (bucket, visitor, at);

-- Visitor analytics for the private stats page (the site also creates this table on first use).
-- No cookies or personal data: visitor is a hash of salt + day + IP + browser, so it changes every day.
CREATE TABLE IF NOT EXISTS events (
  day     TEXT    NOT NULL,              -- YYYY-MM-DD (UTC)
  at      INTEGER NOT NULL,              -- milliseconds since 1970
  name    TEXT    NOT NULL,              -- view | design | edit | export | export_fail | ready | link | cards | lang | contact | error
  page    TEXT,                          -- landing | maker | other
  lang    TEXT,                          -- interface language
  country TEXT,                          -- from Cloudflare
  device  TEXT,                          -- phone | tablet | computer
  visitor TEXT    NOT NULL,              -- daily hash, can't be traced back
  props   TEXT                           -- small JSON with the event's details
);
CREATE INDEX IF NOT EXISTS idx_events_day ON events (day, name);
