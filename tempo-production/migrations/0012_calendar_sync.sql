ALTER TABLE agenda_activities ADD COLUMN sync_lease INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agenda_activities ADD COLUMN sync_token TEXT NOT NULL DEFAULT '';
ALTER TABLE agenda_activities ADD COLUMN last_sync_at TEXT;
CREATE INDEX agenda_activities_sync ON agenda_activities(sync_state,synced_revision,sync_revision);
