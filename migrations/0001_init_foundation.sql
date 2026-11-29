-- Stage 1: Technical foundation schema for ABR1 Portal (Cloudflare D1)
-- Note: Cloudflare D1 enforces foreign key constraints by default;
-- do not emit PRAGMA foreign_keys = ON in migrations or queries.

CREATE TABLE IF NOT EXISTS system_metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO system_metadata (key, value, updated_at)
VALUES
  ('complex_id', 'abr1', '2026-11-28T00:00:00.000Z'),
  ('complex_name', 'Alanya Beach Resort 1', '2026-11-28T00:00:00.000Z'),
  ('foundation_stage', '1', '2026-11-28T00:00:00.000Z'),
  ('supported_languages', 'ru,tr,en,uk,fa,bs', '2026-11-28T00:00:00.000Z'),
  ('default_timezone', 'Europe/Istanbul', '2026-11-28T00:00:00.000Z')
ON CONFLICT(key) DO NOTHING;
