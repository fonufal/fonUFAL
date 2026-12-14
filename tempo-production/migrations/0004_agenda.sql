PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS agenda_meetings (
 id TEXT PRIMARY KEY,
 day TEXT NOT NULL UNIQUE,
 starts_at TEXT NOT NULL,
 ends_at TEXT NOT NULL,
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 15 AND 240),
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','closed','cancelled')),
 revision INTEGER NOT NULL DEFAULT 1,
 synced_revision INTEGER NOT NULL DEFAULT 0,
 sync_state TEXT NOT NULL DEFAULT 'pending',
 sync_lease INTEGER NOT NULL DEFAULT 0,
 sync_token TEXT NOT NULL DEFAULT '',
 google_id TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS agenda_presentations (
 meeting_id TEXT NOT NULL REFERENCES agenda_meetings(id),
 email TEXT NOT NULL REFERENCES accounts(email),
 presenter TEXT NOT NULL,
 title TEXT NOT NULL,
 abstract TEXT NOT NULL,
 kind TEXT NOT NULL,
 duration INTEGER NOT NULL CHECK(duration IN (15,30,45,60)),
 material TEXT NOT NULL DEFAULT '',
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(meeting_id,email)
);
CREATE TRIGGER IF NOT EXISTS agenda_capacity_insert BEFORE INSERT ON agenda_presentations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agenda_meetings WHERE id=NEW.meeting_id AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR NEW.duration+COALESCE((SELECT SUM(duration) FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email),0)>(SELECT capacity FROM agenda_meetings WHERE id=NEW.meeting_id) THEN RAISE(ABORT,'agenda_unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS agenda_capacity_update BEFORE UPDATE ON agenda_presentations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agenda_meetings WHERE id=NEW.meeting_id AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR NEW.duration+COALESCE((SELECT SUM(duration) FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email),0)>(SELECT capacity FROM agenda_meetings WHERE id=NEW.meeting_id) THEN RAISE(ABORT,'agenda_unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS agenda_revision_insert AFTER INSERT ON agenda_presentations BEGIN UPDATE agenda_meetings SET revision=revision+1,sync_state='pending' WHERE id=NEW.meeting_id; END;
CREATE TRIGGER IF NOT EXISTS agenda_revision_update AFTER UPDATE ON agenda_presentations BEGIN UPDATE agenda_meetings SET revision=revision+1,sync_state='pending' WHERE id=NEW.meeting_id; END;
CREATE TRIGGER IF NOT EXISTS agenda_revision_delete AFTER DELETE ON agenda_presentations BEGIN UPDATE agenda_meetings SET revision=revision+1,sync_state='pending' WHERE id=OLD.meeting_id; END;
