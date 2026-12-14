-- One active presentation per future Tuesday. Existing historical rows are preserved.
-- Fail closed if a future date already has competing bookings; resolve manually before migration.
CREATE TABLE calendar_single_booking_preflight (conflicts INTEGER CHECK(conflicts=0));
INSERT INTO calendar_single_booking_preflight SELECT COUNT(*) FROM (
 SELECT p.meeting_id FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id
 WHERE p.outcome='scheduled' AND m.starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
 GROUP BY p.meeting_id HAVING COUNT(*)>1
);
DROP TABLE calendar_single_booking_preflight;
CREATE INDEX IF NOT EXISTS agenda_active_booking ON agenda_presentations(meeting_id,outcome);
-- D1 serializes writes. These triggers run inside the same SQL statement as the booking;
-- an upsert by the same presenter is allowed, a different presenter is rejected.
CREATE TRIGGER agenda_single_insert BEFORE INSERT ON agenda_presentations
WHEN NEW.outcome='scheduled'
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email AND outcome='scheduled') THEN RAISE(ABORT,'agenda_booked') END;
END;
CREATE TRIGGER agenda_single_update BEFORE UPDATE OF meeting_id,email,outcome ON agenda_presentations
WHEN NEW.outcome='scheduled' AND EXISTS(SELECT 1 FROM agenda_meetings WHERE id=NEW.meeting_id AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_presentations WHERE meeting_id=NEW.meeting_id AND email<>NEW.email AND outcome='scheduled') THEN RAISE(ABORT,'agenda_booked') END;
END;
DROP TRIGGER IF EXISTS agenda_move_insert;
CREATE TRIGGER agenda_move_insert AFTER INSERT ON agenda_moves
BEGIN
 SELECT CASE WHEN NEW.old_meeting=NEW.new_meeting OR NOT EXISTS(
  SELECT 1 FROM agenda_presentations p JOIN agenda_meetings m ON m.id=p.meeting_id
  WHERE p.meeting_id=NEW.old_meeting AND p.email=NEW.email AND p.outcome='scheduled'
   AND m.state<>'cancelled' AND m.starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
 ) THEN RAISE(ABORT,'agenda_unavailable') END;
 INSERT INTO agenda_presentations(meeting_id,email,presenter,title,abstract,kind,duration,material,visibility,outcome,coauthors,public_material,consent_at,consent_version,reference,affiliation)
 SELECT NEW.new_meeting,email,presenter,title,abstract,kind,duration,material,visibility,'scheduled',coauthors,public_material,consent_at,consent_version,reference,affiliation FROM agenda_presentations
 WHERE meeting_id=NEW.old_meeting AND email=NEW.email AND outcome='scheduled'
 ON CONFLICT(meeting_id,email) DO UPDATE SET presenter=excluded.presenter,title=excluded.title,abstract=excluded.abstract,kind=excluded.kind,duration=excluded.duration,material=excluded.material,visibility=excluded.visibility,outcome='scheduled',coauthors=excluded.coauthors,public_material=excluded.public_material,consent_at=excluded.consent_at,consent_version=excluded.consent_version,reference=excluded.reference,affiliation=excluded.affiliation,updated_at=CURRENT_TIMESTAMP
 WHERE agenda_presentations.outcome IN('cancelled','postponed');
 SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'agenda_unavailable') END;
 UPDATE agenda_presentations SET outcome='postponed',updated_at=CURRENT_TIMESTAMP WHERE meeting_id=NEW.old_meeting AND email=NEW.email AND outcome='scheduled';
END;
