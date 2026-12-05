-- Phase 1B: Seed ABR1 complex settings and base aidat tariff in system_metadata
-- Note: Do NOT insert rows into apartments here; apartments are seeded by runtime/test bootstrap scripts.

INSERT INTO system_metadata (key, value, updated_at)
VALUES
  ('complex_name', 'Alanya Beach Resort 1 (ABR1)', '2026-12-04T00:00:00.000Z'),
  ('default_aidat', '2400', '2026-12-04T00:00:00.000Z'),
  ('bank_recipient', 'ABR1 Site Yönetimi', '2026-12-04T00:00:00.000Z'),
  ('bank_name', 'Ziraat Bankası · Alanya Mahmutlar Şubesi', '2026-12-04T00:00:00.000Z'),
  ('bank_iban', 'TR42 0001 0021 4800 0084 1250 01', '2026-12-04T00:00:00.000Z')
ON CONFLICT(key) DO NOTHING;
