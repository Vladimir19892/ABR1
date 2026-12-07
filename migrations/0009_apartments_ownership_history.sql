-- Phase 2+: Apartment occupancy status and historical person_apartments periods
-- Note: Preserves all existing apartment IDs, foreign keys, triggers, and person_apartments rows.

ALTER TABLE apartments
  ADD COLUMN occupancy_status TEXT NOT NULL DEFAULT 'unknown'
  CHECK (
    occupancy_status IN (
      'unknown',
      'vacant',
      'owner_occupied',
      'rented',
      'temporarily_unoccupied',
      'under_renovation'
    )
  );

CREATE TABLE person_apartments_v2 (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  apartment_id TEXT NOT NULL REFERENCES apartments(id) ON DELETE RESTRICT,
  relationship_type TEXT NOT NULL CHECK (
    relationship_type IN (
      'owner',
      'co_owner',
      'tenant',
      'family_member',
      'authorized_representative'
    )
  ),
  is_primary_contact INTEGER NOT NULL DEFAULT 0 CHECK (is_primary_contact IN (0,1)),
  can_view_finances INTEGER NOT NULL DEFAULT 0 CHECK (can_view_finances IN (0,1)),
  finance_access_granted_by TEXT REFERENCES people(id) ON DELETE SET NULL,
  finance_access_granted_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  valid_from TEXT NOT NULL,
  valid_to TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO person_apartments_v2 (
  id,
  person_id,
  apartment_id,
  relationship_type,
  is_primary_contact,
  can_view_finances,
  finance_access_granted_by,
  finance_access_granted_at,
  is_active,
  valid_from,
  valid_to,
  created_at,
  updated_at
)
SELECT
  id,
  person_id,
  apartment_id,
  relationship_type,
  is_primary_contact,
  can_view_finances,
  finance_access_granted_by,
  finance_access_granted_at,
  is_active,
  valid_from,
  valid_to,
  created_at,
  updated_at
FROM person_apartments;

DROP TABLE person_apartments;

ALTER TABLE person_apartments_v2 RENAME TO person_apartments;

CREATE UNIQUE INDEX IF NOT EXISTS idx_person_apartments_unique_active
  ON person_apartments(person_id, apartment_id, relationship_type)
  WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_person_apartments_person_active
  ON person_apartments(person_id, is_active, apartment_id);

CREATE INDEX IF NOT EXISTS idx_person_apartments_apartment_active
  ON person_apartments(apartment_id, is_active, relationship_type);

CREATE INDEX IF NOT EXISTS idx_person_apartments_apartment_history
  ON person_apartments(apartment_id, is_active, valid_from DESC);
