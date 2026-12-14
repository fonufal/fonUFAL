-- Explicit, per-semester calendar. Applying the migration enables no notifications.
CREATE TABLE IF NOT EXISTS tempo_notice_calendar (
  scope_id TEXT PRIMARY KEY REFERENCES scopes(id),
  opens_ms INTEGER NOT NULL CHECK (opens_ms>0),
  deadline_ms INTEGER NOT NULL CHECK (deadline_ms>opens_ms),
  lead_ms INTEGER NOT NULL DEFAULT 86400000 CHECK (lead_ms BETWEEN 3600000 AND 604800000),
  CHECK (deadline_ms-opens_ms>lead_ms)
);
-- Separate queue preserves the existing plan outbox and its provider idempotency keys.
CREATE TABLE IF NOT EXISTS tempo_calendar_outbox (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  scope_id TEXT NOT NULL REFERENCES tempo_notice_calendar(scope_id),
  student_email TEXT NOT NULL REFERENCES accounts(email),
  kind TEXT NOT NULL CHECK (kind IN ('opening','deadline','overdue')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','sent','failed','suppressed')),
  created_ms INTEGER NOT NULL,
  available_ms INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_until_ms INTEGER,
  delivered_ms INTEGER,
  UNIQUE(scope_id,student_email,kind)
);
CREATE INDEX IF NOT EXISTS tempo_calendar_pending ON tempo_calendar_outbox(status,available_ms,created_ms);
CREATE INDEX IF NOT EXISTS tempo_calendar_leases ON tempo_calendar_outbox(status,lease_until_ms);
