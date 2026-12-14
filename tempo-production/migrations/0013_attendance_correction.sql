ALTER TABLE room_attendance ADD COLUMN voided INTEGER NOT NULL DEFAULT 0 CHECK(voided IN(0,1));
ALTER TABLE room_attendance ADD COLUMN correction_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE room_attendance ADD COLUMN correction_actor TEXT;
DROP TRIGGER IF EXISTS room_attendance_overlap;
CREATE TRIGGER room_attendance_overlap BEFORE INSERT ON room_attendance WHEN NEW.voided=0
BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM room_attendance WHERE email=NEW.email AND day=NEW.day AND voided=0 AND start_min<NEW.end_min AND end_min>NEW.start_min) THEN RAISE(ABORT,'room_attendance_overlap') END; END;
CREATE TRIGGER room_attendance_overlap_update BEFORE UPDATE OF start_min,end_min,day,voided ON room_attendance WHEN NEW.voided=0
BEGIN SELECT CASE WHEN EXISTS(SELECT 1 FROM room_attendance WHERE id<>NEW.id AND email=NEW.email AND day=NEW.day AND voided=0 AND start_min<NEW.end_min AND end_min>NEW.start_min) THEN RAISE(ABORT,'room_attendance_overlap') END; END;
CREATE TABLE attendance_corrections(
 id INTEGER PRIMARY KEY AUTOINCREMENT,record_id TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,old_start INTEGER NOT NULL,old_end INTEGER NOT NULL,new_start INTEGER NOT NULL,new_end INTEGER NOT NULL,voided INTEGER NOT NULL,at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER attendance_correction_log AFTER UPDATE OF start_min,end_min,voided ON room_attendance
WHEN NEW.start_min<>OLD.start_min OR NEW.end_min<>OLD.end_min OR NEW.voided<>OLD.voided
BEGIN
 INSERT INTO attendance_corrections(record_id,actor,reason,old_start,old_end,new_start,new_end,voided) VALUES(NEW.id,NEW.correction_actor,NEW.correction_reason,OLD.start_min,OLD.end_min,NEW.start_min,NEW.end_min,NEW.voided);
END;
CREATE TRIGGER attendance_corrections_no_update BEFORE UPDATE ON attendance_corrections BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TRIGGER attendance_corrections_no_delete BEFORE DELETE ON attendance_corrections BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
