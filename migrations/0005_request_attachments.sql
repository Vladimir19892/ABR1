-- Stage 4: Request Attachments Metadata & Attachment Audit Events (Cloudflare R2)
-- Note: Cloudflare D1 enforces foreign key constraints by default.
-- Never stores public URLs; object_key is an unpredictable private R2 path.

CREATE TABLE IF NOT EXISTS request_attachments (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  uploaded_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  original_filename TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL CHECK (
    mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')
  ),
  file_size INTEGER NOT NULL CHECK (file_size > 0 AND file_size <= 10485760),
  attachment_type TEXT NOT NULL CHECK (attachment_type IN ('image', 'document')),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by_person_id TEXT REFERENCES people(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_request_attachments_request_active
  ON request_attachments(request_id, deleted_at, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_request_attachments_uploader
  ON request_attachments(uploaded_by_person_id, created_at DESC);

-- Extend request_events CHECK constraint with immutable Stage 4 attachment events.
CREATE TABLE request_events_v2 (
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
      'CANCELLED',
      'ATTACHMENT_UPLOADED',
      'ATTACHMENT_DELETED',
      'ATTACHMENT_UPLOAD_FAILED'
    )
  ),
  from_value TEXT,
  to_value TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  trace_request_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

INSERT INTO request_events_v2 (
  id, request_id, actor_person_id, event_type, from_value, to_value,
  metadata_json, trace_request_id, created_at
)
SELECT
  id, request_id, actor_person_id, event_type, from_value, to_value,
  metadata_json, trace_request_id, created_at
FROM request_events;

DROP TABLE request_events;
ALTER TABLE request_events_v2 RENAME TO request_events;

CREATE INDEX IF NOT EXISTS idx_request_events_request
  ON request_events(request_id, created_at ASC);

-- Ensure attachment_count is synchronized with active records.
UPDATE requests
SET attachment_count = (
  SELECT COUNT(*)
  FROM request_attachments ra
  WHERE ra.request_id = requests.id
    AND ra.deleted_at IS NULL
);

INSERT INTO system_metadata (key, value, updated_at)
VALUES ('foundation_stage', '4', '2026-11-29T00:00:00.000Z')
ON CONFLICT(key) DO UPDATE SET
  value = excluded.value,
  updated_at = excluded.updated_at;
