ALTER TABLE agenda_presentations ADD COLUMN consent_at TEXT;
ALTER TABLE agenda_presentations ADD COLUMN consent_version TEXT;
ALTER TABLE agenda_presentations ADD COLUMN reference TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_presentations ADD COLUMN affiliation TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_meetings ADD COLUMN publish INTEGER NOT NULL DEFAULT 0 CHECK(publish IN(0,1));
ALTER TABLE agenda_meetings ADD COLUMN last_sync_at TEXT;
ALTER TABLE agenda_meetings ADD COLUMN last_sync_error TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_meetings ADD COLUMN remote_etag TEXT;
ALTER TABLE agenda_minutes ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0 CHECK(restricted IN(0,1));
CREATE TABLE IF NOT EXISTS calendar_delegates(
 email TEXT NOT NULL REFERENCES accounts(email),
 capability TEXT NOT NULL CHECK(capability IN('project','meetings','resource','orientation')),
 object_id TEXT NOT NULL,
 PRIMARY KEY(email,capability,object_id)
);
CREATE TABLE IF NOT EXISTS calendar_stipends(
 id TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES accounts(email), semester TEXT NOT NULL, label TEXT NOT NULL,
 UNIQUE(email,semester,label)
);
ALTER TABLE calendar_profiles ADD COLUMN stipend_id TEXT REFERENCES calendar_stipends(id);
CREATE TABLE IF NOT EXISTS calendar_external_events(
 google_id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS calendar_sync_health(
 id INTEGER PRIMARY KEY CHECK(id=1), last_attempt TEXT, last_success TEXT, error TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO calendar_sync_health(id) VALUES(1);
CREATE TABLE IF NOT EXISTS calendar_weekly_reports(
 scope_id TEXT NOT NULL, email TEXT NOT NULL, week TEXT NOT NULL, work TEXT NOT NULL, evidence TEXT NOT NULL DEFAULT '', blockers TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(scope_id,email,week)
);
-- Previously created development records have no consent evidence; never infer permission to publish.
DROP TRIGGER IF EXISTS agenda_capacity_update;
UPDATE agenda_presentations SET visibility='internal',public_material=0 WHERE consent_at IS NULL;
CREATE TRIGGER agenda_capacity_update BEFORE UPDATE OF duration,title,abstract,material,visibility,kind,meeting_id ON agenda_presentations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agenda_meetings WHERE id=NEW.meeting_id AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR NEW.duration+COALESCE((SELECT SUM(duration) FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email AND outcome NOT IN('cancelled','postponed')),0)>(SELECT capacity FROM agenda_meetings WHERE id=NEW.meeting_id) THEN RAISE(ABORT,'agenda_unavailable') END;
END;
DROP TRIGGER IF EXISTS agenda_capacity_insert;
CREATE TRIGGER agenda_capacity_insert BEFORE INSERT ON agenda_presentations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM agenda_meetings WHERE id=NEW.meeting_id AND state='open' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')) OR NEW.duration+COALESCE((SELECT SUM(duration) FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email AND outcome NOT IN('cancelled','postponed')),0)>(SELECT capacity FROM agenda_meetings WHERE id=NEW.meeting_id) THEN RAISE(ABORT,'agenda_unavailable') END;
END;
-- Reagendamento must not destroy the historical entry.
CREATE TABLE IF NOT EXISTS agenda_moves(
 id TEXT PRIMARY KEY, email TEXT NOT NULL, old_meeting TEXT NOT NULL, new_meeting TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER IF NOT EXISTS agenda_move_insert AFTER INSERT ON agenda_moves
BEGIN
 INSERT INTO agenda_presentations(meeting_id,email,presenter,title,abstract,kind,duration,material,visibility,outcome,coauthors,public_material,consent_at,consent_version,reference,affiliation)
 SELECT NEW.new_meeting,email,presenter,title,abstract,kind,duration,material,visibility,'scheduled',coauthors,public_material,consent_at,consent_version,reference,affiliation FROM agenda_presentations WHERE meeting_id=NEW.old_meeting AND email=NEW.email AND outcome='scheduled';
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'agenda_unavailable') END;
 UPDATE agenda_presentations SET outcome='postponed' WHERE meeting_id=NEW.old_meeting AND email=NEW.email;
END;
