CREATE TABLE access_requests (
 id TEXT PRIMARY KEY,
 email TEXT NOT NULL UNIQUE,
 google_sub TEXT NOT NULL UNIQUE,
 display_name TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','denied','revoked')),
 created_at INTEGER NOT NULL,
 decided_at INTEGER,
 decided_by TEXT REFERENCES accounts(email),
 notice_sent_at INTEGER,
 notice_attempt_at INTEGER,
 notice_attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX access_requests_pending ON access_requests(state,created_at);
