
CREATE TABLE IF NOT EXISTS calendar_profiles (
 scope_id TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('ic','postgraduate','researcher','collaborator')),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(scope_id,email),
 FOREIGN KEY(scope_id,email) REFERENCES memberships(scope_id,email) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS room_weekly (
 email TEXT PRIMARY KEY REFERENCES accounts(email), slots TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS room_overrides (
 email TEXT NOT NULL REFERENCES accounts(email), day TEXT NOT NULL, slots TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(email,day)
);
CREATE TABLE IF NOT EXISTS room_attendance (
 id TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES accounts(email), day TEXT NOT NULL, start_min INTEGER NOT NULL CHECK(start_min>=0 AND start_min<1440),
 end_min INTEGER NOT NULL CHECK(end_min>start_min AND end_min<=1440), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS room_attendance_day ON room_attendance(day,email);
CREATE TRIGGER IF NOT EXISTS room_attendance_overlap BEFORE INSERT ON room_attendance
BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM room_attendance WHERE email=NEW.email AND day=NEW.day AND start_min<NEW.end_min AND end_min>NEW.start_min) THEN RAISE(ABORT,'room_attendance_overlap') END; END;
CREATE TABLE IF NOT EXISTS calendar_audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, operation TEXT NOT NULL, object_id TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE agenda_presentations ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public' CHECK(visibility IN('public','internal'));
ALTER TABLE agenda_presentations ADD COLUMN outcome TEXT NOT NULL DEFAULT 'scheduled' CHECK(outcome IN('scheduled','completed','postponed','cancelled'));
ALTER TABLE agenda_presentations ADD COLUMN coauthors TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_presentations ADD COLUMN public_material INTEGER NOT NULL DEFAULT 1 CHECK(public_material IN(0,1));
CREATE TABLE IF NOT EXISTS agenda_rsvp(
 meeting_id TEXT NOT NULL REFERENCES agenda_meetings(id), email TEXT NOT NULL REFERENCES accounts(email), response TEXT NOT NULL CHECK(response IN('attending','absent')),
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(meeting_id,email)
);
