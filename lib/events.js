/* The events table for visitor analytics (created on first use, also in schema.sql). */

let ready = null;
export const setupEvents = db => ready || (ready = db.batch([
  db.prepare(`CREATE TABLE IF NOT EXISTS events (
    day TEXT NOT NULL, at INTEGER NOT NULL, name TEXT NOT NULL, page TEXT, lang TEXT,
    country TEXT, device TEXT, visitor TEXT NOT NULL, props TEXT)`),
  db.prepare("CREATE INDEX IF NOT EXISTS idx_events_day ON events (day, name)")
]).catch(e => { ready = null; throw e; }));

// Events older than this are deleted (see the privacy note on the site).
export const KEEP_DAYS = 395;
