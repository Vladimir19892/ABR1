-- Stage 1: Core identity, multi-role RBAC, apartments, and apartment relationships
-- Note: Cloudflare D1 enforces foreign key constraints by default.
-- System roles (person_roles) are strictly separated from apartment legal relationships (person_apartments).

CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY,
  email TEXT,
  email_normalized TEXT UNIQUE,
  phone TEXT,
  legal_original_name TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'ru' CHECK (preferred_language IN ('ru','tr','en','uk','fa','bs')),
  status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','suspended')),
  password_hash TEXT,
  password_algo_version TEXT,
  password_updated_at TEXT,
  failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS person_name_variants (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  language TEXT NOT NULL CHECK (language IN ('ru','tr','en','uk','fa','bs')),
  transliterated_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(person_id, language)
);

CREATE TABLE IF NOT EXISTS person_roles (
  id TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (
    role IN (
      'MANAGER',
      'ACCOUNTANT',
      'MAINTENANCE_STAFF',
      'PROPERTY_OWNER',
      'TENANT_RESIDENT'
    )
  ),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  granted_by_person_id TEXT REFERENCES people(id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE(person_id, role)
);

CREATE INDEX IF NOT EXISTS idx_person_roles_person_active
  ON person_roles(person_id, is_active, role);

CREATE TABLE IF NOT EXISTS apartments (
  id TEXT PRIMARY KEY,
  block TEXT NOT NULL CHECK (block IN ('A','B')),
  unit_number INTEGER NOT NULL CHECK (unit_number >= 1),
  floor INTEGER,
  layout TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(block, unit_number)
);

CREATE TABLE IF NOT EXISTS person_apartments (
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
  updated_at TEXT NOT NULL,
  UNIQUE(person_id, apartment_id, relationship_type)
);

CREATE INDEX IF NOT EXISTS idx_person_apartments_person_active
  ON person_apartments(person_id, is_active, apartment_id);

CREATE INDEX IF NOT EXISTS idx_person_apartments_apartment_active
  ON person_apartments(apartment_id, is_active, relationship_type);
