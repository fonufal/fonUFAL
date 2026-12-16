-- Record provenance without rewriting or reclassifying earlier planning history.
ALTER TABLE plans ADD COLUMN pending_version_source TEXT CHECK(pending_version_source IN ('self_confirmed','coordination_approved'));
ALTER TABLE history ADD COLUMN version_source TEXT CHECK(version_source IN ('self_confirmed','coordination_approved'));
CREATE TRIGGER plan_version_source_record AFTER INSERT ON history
WHEN EXISTS(
 SELECT 1 FROM plans WHERE scope_id=NEW.scope_id AND email=NEW.email
 AND version=NEW.version AND pending_version_source IS NOT NULL
) BEGIN
 UPDATE history SET version_source=(
  SELECT pending_version_source FROM plans WHERE scope_id=NEW.scope_id AND email=NEW.email
 ) WHERE id=NEW.id;
 -- The staged decision is consumed by this version, not inherited by an older Worker.
 UPDATE plans SET pending_version_source=NULL WHERE scope_id=NEW.scope_id AND email=NEW.email;
END;

-- A self-confirmation is never a coordination notification, regardless of trigger order.
CREATE TRIGGER plan_self_confirmation_no_notice BEFORE INSERT ON tempo_notification_outbox
WHEN EXISTS(
 SELECT 1 FROM plans WHERE scope_id=NEW.scope_id AND email=NEW.student_email
 AND version=NEW.plan_version AND pending_version_source='self_confirmed'
) OR EXISTS(
 SELECT 1 FROM history WHERE scope_id=NEW.scope_id AND email=NEW.student_email
 AND version=NEW.plan_version AND version_source='self_confirmed'
) BEGIN
 SELECT RAISE(IGNORE);
END;
