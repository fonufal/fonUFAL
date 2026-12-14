-- Immutable presentation snapshots. Only internal, authorized access through the API.
CREATE TABLE presentation_versions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id TEXT NOT NULL, email TEXT NOT NULL,
 operation TEXT NOT NULL, snapshot TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX presentation_versions_lookup ON presentation_versions(meeting_id,email,id);
INSERT INTO presentation_versions(meeting_id,email,operation,snapshot)
 SELECT meeting_id,email,'baseline',json_object('title',title,'abstract',abstract,'presenter',presenter,'kind',kind,'duration',duration,'material',material,'visibility',visibility,'outcome',outcome,'coauthors',coauthors,'reference',reference,'affiliation',affiliation,'public_material',public_material,'consent_at',consent_at,'consent_version',consent_version) FROM agenda_presentations;
CREATE TRIGGER presentation_version_insert AFTER INSERT ON agenda_presentations BEGIN
 INSERT INTO presentation_versions(meeting_id,email,operation,snapshot) VALUES(NEW.meeting_id,NEW.email,'insert',json_object('title',NEW.title,'abstract',NEW.abstract,'presenter',NEW.presenter,'kind',NEW.kind,'duration',NEW.duration,'material',NEW.material,'visibility',NEW.visibility,'outcome',NEW.outcome,'coauthors',NEW.coauthors,'reference',NEW.reference,'affiliation',NEW.affiliation,'public_material',NEW.public_material,'consent_at',NEW.consent_at,'consent_version',NEW.consent_version));
END;
CREATE TRIGGER presentation_version_update AFTER UPDATE ON agenda_presentations BEGIN
 INSERT INTO presentation_versions(meeting_id,email,operation,snapshot) VALUES(NEW.meeting_id,NEW.email,'update',json_object('title',NEW.title,'abstract',NEW.abstract,'presenter',NEW.presenter,'kind',NEW.kind,'duration',NEW.duration,'material',NEW.material,'visibility',NEW.visibility,'outcome',NEW.outcome,'coauthors',NEW.coauthors,'reference',NEW.reference,'affiliation',NEW.affiliation,'public_material',NEW.public_material,'consent_at',NEW.consent_at,'consent_version',NEW.consent_version));
END;
CREATE TRIGGER presentation_version_delete AFTER DELETE ON agenda_presentations BEGIN
 INSERT INTO presentation_versions(meeting_id,email,operation,snapshot) VALUES(OLD.meeting_id,OLD.email,'delete',json_object('title',OLD.title,'abstract',OLD.abstract,'presenter',OLD.presenter,'kind',OLD.kind,'duration',OLD.duration,'material',OLD.material,'visibility',OLD.visibility,'outcome',OLD.outcome,'coauthors',OLD.coauthors,'reference',OLD.reference,'affiliation',OLD.affiliation,'public_material',OLD.public_material,'consent_at',OLD.consent_at,'consent_version',OLD.consent_version));
END;
CREATE TRIGGER presentation_versions_no_update BEFORE UPDATE ON presentation_versions BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TRIGGER presentation_versions_no_delete BEFORE DELETE ON presentation_versions BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TABLE attendance_versions(
 id INTEGER PRIMARY KEY AUTOINCREMENT, record_id TEXT NOT NULL, email TEXT NOT NULL, day TEXT NOT NULL, start_min INTEGER NOT NULL,end_min INTEGER NOT NULL, operation TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO attendance_versions(record_id,email,day,start_min,end_min,operation) SELECT id,email,day,start_min,end_min,'baseline' FROM room_attendance;
CREATE TRIGGER attendance_version_insert AFTER INSERT ON room_attendance BEGIN
 INSERT INTO attendance_versions(record_id,email,day,start_min,end_min,operation) VALUES(NEW.id,NEW.email,NEW.day,NEW.start_min,NEW.end_min,'insert'); END;
CREATE TRIGGER attendance_version_delete AFTER DELETE ON room_attendance BEGIN
 INSERT INTO attendance_versions(record_id,email,day,start_min,end_min,operation) VALUES(OLD.id,OLD.email,OLD.day,OLD.start_min,OLD.end_min,'delete'); END;
CREATE TRIGGER attendance_version_update AFTER UPDATE ON room_attendance BEGIN
 INSERT INTO attendance_versions(record_id,email,day,start_min,end_min,operation) VALUES(NEW.id,NEW.email,NEW.day,NEW.start_min,NEW.end_min,'update'); END;
CREATE TRIGGER attendance_versions_no_update BEFORE UPDATE ON attendance_versions BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
CREATE TRIGGER attendance_versions_no_delete BEFORE DELETE ON attendance_versions BEGIN SELECT RAISE(ABORT,'immutable_history'); END;
