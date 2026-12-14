-- Producer/consumer stay off until separately enabled by the institutional administrator.
CREATE TABLE IF NOT EXISTS tempo_notification_settings (
  id INTEGER PRIMARY KEY CHECK (id=1), enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1))
);
INSERT OR IGNORE INTO tempo_notification_settings(id,enabled) VALUES(1,0);

CREATE TABLE IF NOT EXISTS tempo_notification_outbox (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  scope_id TEXT NOT NULL,
  student_email TEXT NOT NULL,
  plan_version INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('submitted','resubmitted','approved','revision')),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','claimed','sent','failed','suppressed')),
  created_ms INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER)*1000),
  available_ms INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  lease_id TEXT,
  lease_until_ms INTEGER,
  delivered_ms INTEGER,
  UNIQUE(scope_id,student_email,plan_version,kind),
  FOREIGN KEY(scope_id,student_email) REFERENCES plans(scope_id,email)
);
CREATE INDEX IF NOT EXISTS tempo_notification_pending ON tempo_notification_outbox(status,available_ms,created_ms);
CREATE INDEX IF NOT EXISTS tempo_notification_leases ON tempo_notification_outbox(status,lease_until_ms);

CREATE TRIGGER IF NOT EXISTS tempo_notification_on_plan_update AFTER UPDATE OF status,version ON plans
WHEN NEW.version>OLD.version
  AND (SELECT enabled FROM tempo_notification_settings WHERE id=1)=1
  AND ((NEW.status='submitted' AND (OLD.status<>'submitted' OR NEW.slots<>OLD.slots))
    OR (OLD.status='submitted' AND NEW.status IN ('approved','revision')))
BEGIN
  INSERT INTO tempo_notification_outbox(scope_id,student_email,plan_version,kind)
  VALUES(NEW.scope_id,NEW.email,NEW.version,
    CASE WHEN NEW.status='submitted' AND OLD.active_slots IS NOT NULL THEN 'resubmitted' ELSE NEW.status END)
  ON CONFLICT(scope_id,student_email,plan_version,kind) DO NOTHING;
END;
