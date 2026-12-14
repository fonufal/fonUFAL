ALTER TABLE agenda_resources ADD COLUMN unit TEXT NOT NULL DEFAULT 'fonUFAL';
ALTER TABLE agenda_resources ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0 CHECK(restricted IN(0,1));
ALTER TABLE agenda_resources ADD COLUMN buffer_min INTEGER NOT NULL DEFAULT 0 CHECK(buffer_min BETWEEN 0 AND 180);
ALTER TABLE agenda_resources ADD COLUMN manager TEXT REFERENCES accounts(email);
ALTER TABLE agenda_activities ADD COLUMN scope_id TEXT REFERENCES scopes(id);
ALTER TABLE agenda_activities ADD COLUMN approval TEXT NOT NULL DEFAULT 'approved' CHECK(approval IN('pending','approved','denied'));
ALTER TABLE agenda_activities ADD COLUMN visibility TEXT NOT NULL DEFAULT 'internal' CHECK(visibility IN('internal','public'));
ALTER TABLE agenda_activities ADD COLUMN consent_at TEXT;
ALTER TABLE agenda_activities ADD COLUMN google_id TEXT;
ALTER TABLE agenda_activities ADD COLUMN sync_revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE agenda_activities ADD COLUMN synced_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agenda_activities ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE agenda_activities ADD COLUMN last_sync_error TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_activities ADD COLUMN remote_etag TEXT;
CREATE TABLE IF NOT EXISTS resource_qualifications(
 resource_id TEXT NOT NULL REFERENCES agenda_resources(id), email TEXT NOT NULL REFERENCES accounts(email), scope_id TEXT NOT NULL REFERENCES scopes(id),
 PRIMARY KEY(resource_id,email,scope_id)
);
CREATE TABLE IF NOT EXISTS resource_blocks(
 id TEXT PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES agenda_resources(id), starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, reason TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS orientation_members(
 resource_id TEXT NOT NULL REFERENCES agenda_resources(id), email TEXT NOT NULL REFERENCES accounts(email),
 PRIMARY KEY(resource_id,email)
);
DROP TRIGGER IF EXISTS agenda_resource_conflict;
CREATE TRIGGER agenda_resource_conflict BEFORE INSERT ON agenda_activities WHEN NEW.resource_id IS NOT NULL AND NEW.status='active' AND NEW.approval<>'denied' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_activities a JOIN agenda_resources r ON r.id=a.resource_id WHERE a.resource_id=NEW.resource_id AND a.status='active' AND a.approval<>'denied' AND julianday(a.starts_at)<julianday(NEW.ends_at)+r.buffer_min/1440.0 AND julianday(a.ends_at)>julianday(NEW.starts_at)-r.buffer_min/1440.0) OR EXISTS(SELECT 1 FROM resource_blocks b JOIN agenda_resources r ON r.id=b.resource_id WHERE b.resource_id=NEW.resource_id AND julianday(b.starts_at)<julianday(NEW.ends_at)+r.buffer_min/1440.0 AND julianday(b.ends_at)>julianday(NEW.starts_at)-r.buffer_min/1440.0) THEN RAISE(ABORT,'resource_conflict') END;
END;
CREATE TRIGGER agenda_resource_update BEFORE UPDATE OF resource_id,starts_at,ends_at,status,approval ON agenda_activities WHEN NEW.resource_id IS NOT NULL AND NEW.status='active' AND NEW.approval<>'denied' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_activities a JOIN agenda_resources r ON r.id=a.resource_id WHERE a.id<>NEW.id AND a.resource_id=NEW.resource_id AND a.status='active' AND a.approval<>'denied' AND julianday(a.starts_at)<julianday(NEW.ends_at)+r.buffer_min/1440.0 AND julianday(a.ends_at)>julianday(NEW.starts_at)-r.buffer_min/1440.0) OR EXISTS(SELECT 1 FROM resource_blocks b JOIN agenda_resources r ON r.id=b.resource_id WHERE b.resource_id=NEW.resource_id AND julianday(b.starts_at)<julianday(NEW.ends_at)+r.buffer_min/1440.0 AND julianday(b.ends_at)>julianday(NEW.starts_at)-r.buffer_min/1440.0) THEN RAISE(ABORT,'resource_conflict') END;
END;
CREATE TRIGGER resource_block_conflict BEFORE INSERT ON resource_blocks BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM agenda_activities a JOIN agenda_resources r ON r.id=a.resource_id WHERE a.resource_id=NEW.resource_id AND a.status='active' AND a.approval<>'denied' AND julianday(a.starts_at)<julianday(NEW.ends_at)+r.buffer_min/1440.0 AND julianday(a.ends_at)>julianday(NEW.starts_at)-r.buffer_min/1440.0) THEN RAISE(ABORT,'resource_conflict') END;
END;
CREATE TRIGGER agenda_activity_revision AFTER UPDATE OF title,description,material,starts_at,ends_at,status,visibility,approval ON agenda_activities
 BEGIN UPDATE agenda_activities SET sync_revision=sync_revision+1,sync_state='pending' WHERE id=NEW.id; END;
