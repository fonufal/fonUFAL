CREATE TABLE IF NOT EXISTS agenda_members(email TEXT PRIMARY KEY REFERENCES accounts(email));
CREATE TABLE IF NOT EXISTS agenda_resources(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,kind TEXT NOT NULL CHECK(kind IN('equipment','orientation')));
CREATE TABLE IF NOT EXISTS agenda_activities(id TEXT PRIMARY KEY,kind TEXT NOT NULL CHECK(kind IN('seminar','scientific','deadline','booking','orientation')), title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', material TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, owner TEXT NOT NULL REFERENCES accounts(email), resource_id TEXT REFERENCES agenda_resources(id), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN('active','cancelled')));
CREATE INDEX IF NOT EXISTS agenda_resources_times ON agenda_activities(resource_id,starts_at,ends_at);
CREATE TRIGGER IF NOT EXISTS agenda_resource_conflict BEFORE INSERT ON agenda_activities WHEN NEW.resource_id IS NOT NULL BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_activities WHERE resource_id=NEW.resource_id AND status='active' AND starts_at<NEW.ends_at AND ends_at>NEW.starts_at) THEN RAISE(ABORT,'resource_conflict') END;
END;
CREATE TABLE IF NOT EXISTS agenda_minutes(meeting_id TEXT PRIMARY KEY REFERENCES agenda_meetings(id), notes TEXT NOT NULL, decisions TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS agenda_availability(id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES agenda_resources(id), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, UNIQUE(resource_id,starts_at));
