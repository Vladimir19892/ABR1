-- Stage 7: Real D1 persistence for announcements, announcement read receipts,
-- document library + visibility, and user notification preferences.

ALTER TABLE people
  ADD COLUMN notification_prefs_json TEXT;

CREATE TABLE IF NOT EXISTS announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'maintenance',
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all','A','B')),
  body TEXT NOT NULL,
  important INTEGER NOT NULL DEFAULT 0 CHECK (important IN (0,1)),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','draft','scheduled')),
  author_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  responsible_name TEXT,
  work_window TEXT,
  attachment_name TEXT,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_announcements_status_published
  ON announcements(status, published_at DESC, created_at DESC);

CREATE TABLE IF NOT EXISTS announcement_reads (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  read_at TEXT NOT NULL,
  PRIMARY KEY (announcement_id, person_id)
);

CREATE INDEX IF NOT EXISTS idx_announcement_reads_person
  ON announcement_reads(person_id, read_at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN ('rules','protocols','tariffs','contracts','forms')),
  visibility TEXT NOT NULL DEFAULT 'all' CHECK (visibility IN ('all','owners','A','B','management')),
  summary TEXT,
  body_paragraphs_json TEXT NOT NULL DEFAULT '[]',
  file_format TEXT NOT NULL DEFAULT 'PDF',
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  file_size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (file_size_bytes >= 0),
  r2_key TEXT,
  content_fallback_base64 TEXT,
  original_filename TEXT NOT NULL,
  uploaded_by_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_visibility_published
  ON documents(visibility, published_at DESC, created_at DESC);
