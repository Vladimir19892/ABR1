-- Stage 3: Service Desk & Requests (requests, updates, internal notes, participants, immutable events)
-- Note: Cloudflare D1 enforces foreign key constraints by default.
-- Preserves Stage 1/2 tables (people, person_roles, apartments, person_apartments, sessions, audit_log).

CREATE TABLE IF NOT EXISTS service_desk_counters (
  name TEXT PRIMARY KEY,
  next_value INTEGER NOT NULL CHECK (next_value >= 1),
  updated_at TEXT NOT NULL
);

INSERT INTO service_desk_counters (name, next_value, updated_at)
VALUES ('request_code', 1, '2026-11-29T00:00:00.000Z')
ON CONFLICT(name) DO NOTHING;

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  request_code TEXT NOT NULL UNIQUE,
  author_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  apartment_id TEXT REFERENCES apartments(id) ON DELETE RESTRICT,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('apartment', 'common_area')),
  block TEXT CHECK (block IN ('A', 'B', 'COMMON') OR block IS NULL),
  location_area TEXT NOT NULL CHECK (
    location_area IN (
      'apartment',
      'block_a_common',
      'block_b_common',
      'elevator',
      'pool',
      'garden_territory',
      'parking',
      'roof_facade',
      'entrance_gate',
      'other_common'
    )
  ),
  location_detail TEXT,
  category TEXT NOT NULL CHECK (
    category IN (
      'plumbing',
      'electrical',
      'elevator',
      'pool',
      'cleaning',
      'garden_territory',
      'pest_control',
      'building_structural',
      'other'
    )
  ),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (
    status IN ('NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING', 'RESOLVED', 'CLOSED', 'CANCELLED')
  ),
  priority TEXT NOT NULL DEFAULT 'NORMAL' CHECK (
    priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')
  ),
  assigned_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  visibility_scope TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (
    visibility_scope IN ('PRIVATE', 'COMPLEX_OPERATIONAL_FEED')
  ),
  is_sensitive INTEGER NOT NULL DEFAULT 0 CHECK (is_sensitive IN (0, 1)),
  public_summary TEXT,
  public_summary_updated_at TEXT,
  public_summary_updated_by TEXT REFERENCES people(id) ON DELETE SET NULL,
  attachment_count INTEGER NOT NULL DEFAULT 0 CHECK (attachment_count >= 0),
  resolution_summary TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  closed_at TEXT,
  cancelled_at TEXT,
  CHECK (
    (scope_type = 'apartment' AND apartment_id IS NOT NULL) OR
    (scope_type = 'common_area' AND apartment_id IS NULL)
  ),
  CHECK (
    NOT (is_sensitive = 1 AND visibility_scope = 'COMPLEX_OPERATIONAL_FEED')
  )
);

CREATE INDEX IF NOT EXISTS idx_requests_author
  ON requests(author_person_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_requests_assigned
  ON requests(assigned_person_id, status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_requests_status_priority
  ON requests(status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_requests_apartment
  ON requests(apartment_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_requests_public_feed
  ON requests(visibility_scope, is_sensitive, created_at DESC);

CREATE TABLE IF NOT EXISTS request_updates (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  author_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  update_type TEXT NOT NULL CHECK (
    update_type IN ('comment', 'work_progress', 'resident_followup', 'resolution_note')
  ),
  message TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_updates_request
  ON request_updates(request_id, created_at ASC);

CREATE TABLE IF NOT EXISTS request_internal_notes (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  author_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  note TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_internal_notes_request
  ON request_internal_notes(request_id, created_at ASC);

CREATE TABLE IF NOT EXISTS request_participants (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  added_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (request_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_request_participants_person
  ON request_participants(person_id, request_id);

CREATE TABLE IF NOT EXISTS request_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  actor_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'CREATED',
      'STATUS_CHANGED',
      'PRIORITY_CHANGED',
      'ASSIGNED',
      'UNASSIGNED',
      'PARTICIPANT_ADDED',
      'PARTICIPANT_REMOVED',
      'PUBLIC_SUMMARY_UPDATED',
      'VISIBILITY_CHANGED',
      'RESOLVED',
      'CLOSED',
      'CANCELLED'
    )
  ),
  from_value TEXT,
  to_value TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  trace_request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_request_events_request
  ON request_events(request_id, created_at ASC);

INSERT INTO system_metadata (key, value, updated_at)
VALUES ('foundation_stage', '3', '2026-11-29T00:00:00.000Z')
ON CONFLICT(key) DO UPDATE SET
  value = excluded.value,
  updated_at = excluded.updated_at;
