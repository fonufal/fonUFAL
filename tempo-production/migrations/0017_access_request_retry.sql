-- Keep old revoked decisions addressable; never reuse an old approval link.
CREATE TABLE access_request_revocations (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL,
 google_sub TEXT NOT NULL,
 display_name TEXT NOT NULL DEFAULT '',
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT REFERENCES accounts(email),
 notice_sent_at INTEGER
);
CREATE INDEX access_request_revocations_date ON access_request_revocations(created_at);
ALTER TABLE access_requests ADD COLUMN notice_first_attempt_at INTEGER;
UPDATE access_requests SET notice_first_attempt_at=notice_attempt_at WHERE notice_attempt_at IS NOT NULL;
CREATE INDEX access_requests_notice_queue ON access_requests(state,notice_sent_at,notice_attempt_at);
