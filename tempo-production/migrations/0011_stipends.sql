ALTER TABLE calendar_stipends ADD COLUMN primary_scope TEXT REFERENCES scopes(id);
CREATE INDEX calendar_profiles_stipend ON calendar_profiles(stipend_id);
CREATE TRIGGER stipend_profile_validate BEFORE UPDATE OF stipend_id,role ON calendar_profiles WHEN NEW.stipend_id IS NOT NULL BEGIN
 SELECT CASE WHEN NEW.role<>'ic' OR NOT EXISTS(SELECT 1 FROM calendar_stipends b JOIN scopes s ON s.id=NEW.scope_id WHERE b.id=NEW.stipend_id AND b.email=NEW.email AND b.semester=s.semester AND b.primary_scope IS NOT NULL) THEN RAISE(ABORT,'stipend_invalid') END;
END;
