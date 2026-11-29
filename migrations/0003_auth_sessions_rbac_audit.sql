-- Stage 2: Sessions, manager-issued auth action tokens, D1 rate limits, and audit log
-- Note: Cloudflare D1 enforces foreign key constraints by default.

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  csrf_token_hash TEXT NOT NULL,
  ip_hash TEXT,
  user_agent TEXT,
  remember_me INTEGER NOT NULL DEFAULT 1 CHECK (remember_me IN (0,1)),
  created_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_sessions_person_active
  ON sessions(person_id, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS auth_action_tokens (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN ('activation','recovery')),
  token_hash TEXT NOT NULL UNIQUE,
  issued_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  revoked_at TEXT,
  revoked_by_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_action_tokens_person
  ON auth_action_tokens(person_id, action_type, used_at, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  window_started_at TEXT NOT NULL,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  blocked_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_auth_rate_limits_blocked
  ON auth_rate_limits(blocked_until);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at
  ON audit_log(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_actor
  ON audit_log(actor_person_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_log_target
  ON audit_log(target_kind, target_id, created_at DESC);

INSERT INTO system_metadata (key, value, updated_at)
VALUES ('foundation_stage', '2', '2026-11-28T00:00:00.000Z')
ON CONFLICT(key) DO UPDATE SET
  value = excluded.value,
  updated_at = excluded.updated_at;
