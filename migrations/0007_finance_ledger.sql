-- Phase 2: Finance Ledger, Apartment Finance State, Idempotency, FIFO Allocations & Expenses
-- Strictly additive migration. Does NOT alter 0001-0006 schemas.

-- 1. Optimistic locking & finance state anchor for every apartment
CREATE TABLE IF NOT EXISTS apartment_finance_state (
  apartment_id TEXT PRIMARY KEY REFERENCES apartments(id) ON DELETE RESTRICT,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  updated_at TEXT NOT NULL
);

INSERT OR IGNORE INTO apartment_finance_state (apartment_id, version, updated_at)
SELECT id, 0, created_at
FROM apartments;

CREATE TRIGGER IF NOT EXISTS trg_apartments_init_finance_state
AFTER INSERT ON apartments
FOR EACH ROW
BEGIN
  INSERT OR IGNORE INTO apartment_finance_state (apartment_id, version, updated_at)
  VALUES (NEW.id, 0, NEW.created_at);
END;

-- 2. Request-scoped & actor-owned idempotency ledger
CREATE TABLE IF NOT EXISTS finance_idempotency (
  id TEXT PRIMARY KEY,
  actor_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  operation_type TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  response_status INTEGER NOT NULL CHECK (response_status >= 100 AND response_status <= 599),
  response_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(actor_person_id, operation_type, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_finance_idempotency_created
  ON finance_idempotency(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_finance_idempotency_actor_op
  ON finance_idempotency(actor_person_id, operation_type, created_at DESC);

-- 3. Immutable charges ledger (derived allocations live in payment_allocations)
CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY,
  charge_code TEXT NOT NULL UNIQUE,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  charge_kind TEXT NOT NULL CHECK (charge_kind IN ('monthly_aidat', 'additional', 'adjustment')),
  period_key TEXT NOT NULL,
  due_date TEXT NOT NULL,
  title TEXT NOT NULL,
  comment TEXT,
  batch_id TEXT,
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'EUR', 'GBP')),
  original_amount_minor INTEGER NOT NULL CHECK (original_amount_minor > 0),
  exchange_rate_micros INTEGER NOT NULL CHECK (exchange_rate_micros > 0),
  amount_try_kurus INTEGER NOT NULL CHECK (amount_try_kurus > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  voided_at TEXT,
  voided_by_person_id TEXT REFERENCES people(id) ON DELETE RESTRICT,
  void_reason TEXT,
  created_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_charges_unique_monthly_aidat
  ON charges(apartment_id, period_key)
  WHERE charge_kind = 'monthly_aidat' AND status = 'active';

CREATE INDEX IF NOT EXISTS idx_charges_apt_fifo
  ON charges(apartment_id, status, due_date ASC, period_key ASC, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_charges_period
  ON charges(period_key, status);

CREATE TRIGGER IF NOT EXISTS trg_charges_require_state_insert
BEFORE INSERT ON charges
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM apartments WHERE id = NEW.apartment_id)
      THEN RAISE(ABORT, 'ERR_APARTMENT_MISSING')
    WHEN NOT EXISTS (SELECT 1 FROM apartment_finance_state WHERE apartment_id = NEW.apartment_id)
      THEN RAISE(ABORT, 'ERR_FINANCE_STATE_MISSING')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_charges_immutable_update
BEFORE UPDATE ON charges
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN OLD.id != NEW.id
      OR OLD.charge_code != NEW.charge_code
      OR OLD.apartment_id != NEW.apartment_id
      OR OLD.charge_kind != NEW.charge_kind
      OR OLD.period_key != NEW.period_key
      OR OLD.due_date != NEW.due_date
      OR OLD.title != NEW.title
      OR COALESCE(OLD.comment, '') != COALESCE(NEW.comment, '')
      OR COALESCE(OLD.batch_id, '') != COALESCE(NEW.batch_id, '')
      OR OLD.original_currency != NEW.original_currency
      OR OLD.original_amount_minor != NEW.original_amount_minor
      OR OLD.exchange_rate_micros != NEW.exchange_rate_micros
      OR OLD.amount_try_kurus != NEW.amount_try_kurus
      OR OLD.created_by_person_id != NEW.created_by_person_id
      OR OLD.created_at != NEW.created_at
      THEN RAISE(ABORT, 'ERR_CHARGE_FIELDS_IMMUTABLE')
    WHEN NOT (OLD.status = 'active' AND NEW.status = 'voided')
      THEN RAISE(ABORT, 'ERR_CHARGE_INVALID_STATUS_TRANSITION')
    WHEN NEW.voided_at IS NULL OR NEW.voided_by_person_id IS NULL OR LENGTH(TRIM(COALESCE(NEW.void_reason, ''))) = 0
      THEN RAISE(ABORT, 'ERR_CHARGE_VOID_METADATA_REQUIRED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_charges_prevent_delete
BEFORE DELETE ON charges
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 4. Immutable payments ledger
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  receipt_code TEXT NOT NULL UNIQUE,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  payment_date TEXT NOT NULL,
  period_key TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
  comment TEXT,
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'EUR', 'GBP')),
  original_amount_minor INTEGER NOT NULL CHECK (original_amount_minor > 0),
  exchange_rate_micros INTEGER NOT NULL CHECK (exchange_rate_micros > 0),
  amount_try_kurus INTEGER NOT NULL CHECK (amount_try_kurus > 0),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reversed_at TEXT,
  reversed_by_person_id TEXT REFERENCES people(id) ON DELETE RESTRICT,
  reversal_reason TEXT,
  created_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payments_apt_fifo
  ON payments(apartment_id, status, payment_date ASC, created_at ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_payments_period
  ON payments(period_key, status);

CREATE TRIGGER IF NOT EXISTS trg_payments_require_state_insert
BEFORE INSERT ON payments
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN NOT EXISTS (SELECT 1 FROM apartments WHERE id = NEW.apartment_id)
      THEN RAISE(ABORT, 'ERR_APARTMENT_MISSING')
    WHEN NOT EXISTS (SELECT 1 FROM apartment_finance_state WHERE apartment_id = NEW.apartment_id)
      THEN RAISE(ABORT, 'ERR_FINANCE_STATE_MISSING')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_payments_immutable_update
BEFORE UPDATE ON payments
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN OLD.id != NEW.id
      OR OLD.receipt_code != NEW.receipt_code
      OR OLD.apartment_id != NEW.apartment_id
      OR OLD.payment_date != NEW.payment_date
      OR OLD.period_key != NEW.period_key
      OR OLD.method != NEW.method
      OR COALESCE(OLD.comment, '') != COALESCE(NEW.comment, '')
      OR OLD.original_currency != NEW.original_currency
      OR OLD.original_amount_minor != NEW.original_amount_minor
      OR OLD.exchange_rate_micros != NEW.exchange_rate_micros
      OR OLD.amount_try_kurus != NEW.amount_try_kurus
      OR OLD.created_by_person_id != NEW.created_by_person_id
      OR OLD.created_at != NEW.created_at
      THEN RAISE(ABORT, 'ERR_PAYMENT_FIELDS_IMMUTABLE')
    WHEN NOT (OLD.status = 'posted' AND NEW.status = 'reversed')
      THEN RAISE(ABORT, 'ERR_PAYMENT_INVALID_STATUS_TRANSITION')
    WHEN NEW.reversed_at IS NULL OR NEW.reversed_by_person_id IS NULL OR LENGTH(TRIM(COALESCE(NEW.reversal_reason, ''))) = 0
      THEN RAISE(ABORT, 'ERR_PAYMENT_REVERSAL_METADATA_REQUIRED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_payments_prevent_delete
BEFORE DELETE ON payments
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 5. Canonical FIFO payment allocations ledger
CREATE TABLE IF NOT EXISTS payment_allocations (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  charge_id TEXT NOT NULL REFERENCES charges(id) ON DELETE RESTRICT,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  amount_try_kurus INTEGER NOT NULL CHECK (amount_try_kurus > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
  created_at TEXT NOT NULL,
  reversed_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_alloc_unique_active_pair
  ON payment_allocations(payment_id, charge_id)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_alloc_payment
  ON payment_allocations(payment_id, status);

CREATE INDEX IF NOT EXISTS idx_alloc_charge
  ON payment_allocations(charge_id, status);

CREATE INDEX IF NOT EXISTS idx_alloc_apt
  ON payment_allocations(apartment_id, status);

CREATE TRIGGER IF NOT EXISTS trg_allocations_validate_insert
BEFORE INSERT ON payment_allocations
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN NEW.status != 'active'
      THEN RAISE(ABORT, 'ERR_ALLOCATION_MUST_INSERT_ACTIVE')
    WHEN NOT EXISTS (
      SELECT 1 FROM payments p
      WHERE p.id = NEW.payment_id AND p.status = 'posted' AND p.apartment_id = NEW.apartment_id
    )
      THEN RAISE(ABORT, 'ERR_ALLOCATION_PAYMENT_INVALID')
    WHEN NOT EXISTS (
      SELECT 1 FROM charges c
      WHERE c.id = NEW.charge_id AND c.status = 'active' AND c.apartment_id = NEW.apartment_id
    )
      THEN RAISE(ABORT, 'ERR_ALLOCATION_CHARGE_INVALID')
    WHEN (
      SELECT COALESCE(SUM(pa.amount_try_kurus), 0)
      FROM payment_allocations pa
      WHERE pa.payment_id = NEW.payment_id AND pa.status = 'active'
    ) + NEW.amount_try_kurus > (
      SELECT p.amount_try_kurus FROM payments p WHERE p.id = NEW.payment_id
    )
      THEN RAISE(ABORT, 'ERR_PAYMENT_OVERALLOCATED')
    WHEN (
      SELECT COALESCE(SUM(pa.amount_try_kurus), 0)
      FROM payment_allocations pa
      WHERE pa.charge_id = NEW.charge_id AND pa.status = 'active'
    ) + NEW.amount_try_kurus > (
      SELECT c.amount_try_kurus FROM charges c WHERE c.id = NEW.charge_id
    )
      THEN RAISE(ABORT, 'ERR_CHARGE_OVERALLOCATED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_allocations_immutable_update
BEFORE UPDATE ON payment_allocations
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN OLD.id != NEW.id
      OR OLD.payment_id != NEW.payment_id
      OR OLD.charge_id != NEW.charge_id
      OR OLD.apartment_id != NEW.apartment_id
      OR OLD.amount_try_kurus != NEW.amount_try_kurus
      OR OLD.created_at != NEW.created_at
      THEN RAISE(ABORT, 'ERR_ALLOCATION_FIELDS_IMMUTABLE')
    WHEN NOT (OLD.status = 'active' AND NEW.status = 'reversed')
      THEN RAISE(ABORT, 'ERR_ALLOCATION_INVALID_STATUS_TRANSITION')
    WHEN NEW.reversed_at IS NULL
      THEN RAISE(ABORT, 'ERR_ALLOCATION_REVERSED_AT_REQUIRED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_allocations_prevent_delete
BEFORE DELETE ON payment_allocations
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 6. Complex expense categories & expenses ledger
CREATE TABLE IF NOT EXISTS expense_categories (
  code TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

INSERT INTO expense_categories (code, sort_order, is_active)
VALUES
  ('pool', 1, 1),
  ('elevators', 2, 1),
  ('electricity', 3, 1),
  ('water', 4, 1),
  ('cleaning_garden', 5, 1),
  ('repairs_maintenance', 6, 1),
  ('security_management', 7, 1),
  ('other', 8, 1)
ON CONFLICT(code) DO NOTHING;

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  expense_code TEXT NOT NULL UNIQUE,
  category_code TEXT NOT NULL REFERENCES expense_categories(code) ON DELETE RESTRICT,
  expense_date TEXT NOT NULL,
  period_key TEXT NOT NULL,
  title TEXT NOT NULL,
  comment TEXT,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'EUR', 'GBP')),
  original_amount_minor INTEGER NOT NULL CHECK (original_amount_minor > 0),
  exchange_rate_micros INTEGER NOT NULL CHECK (exchange_rate_micros > 0),
  amount_try_kurus INTEGER NOT NULL CHECK (amount_try_kurus > 0),
  status TEXT NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'reversed')),
  reversed_at TEXT,
  reversed_by_person_id TEXT REFERENCES people(id) ON DELETE RESTRICT,
  reversal_reason TEXT,
  created_by_person_id TEXT NOT NULL REFERENCES people(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_period
  ON expenses(period_key, status, expense_date DESC);

CREATE TRIGGER IF NOT EXISTS trg_expenses_immutable_update
BEFORE UPDATE ON expenses
FOR EACH ROW
BEGIN
  SELECT CASE
    WHEN OLD.id != NEW.id
      OR OLD.expense_code != NEW.expense_code
      OR OLD.category_code != NEW.category_code
      OR OLD.expense_date != NEW.expense_date
      OR OLD.period_key != NEW.period_key
      OR OLD.title != NEW.title
      OR COALESCE(OLD.comment, '') != COALESCE(NEW.comment, '')
      OR OLD.method != NEW.method
      OR OLD.original_currency != NEW.original_currency
      OR OLD.original_amount_minor != NEW.original_amount_minor
      OR OLD.exchange_rate_micros != NEW.exchange_rate_micros
      OR OLD.amount_try_kurus != NEW.amount_try_kurus
      OR OLD.created_by_person_id != NEW.created_by_person_id
      OR OLD.created_at != NEW.created_at
      THEN RAISE(ABORT, 'ERR_EXPENSE_FIELDS_IMMUTABLE')
    WHEN NOT (OLD.status = 'posted' AND NEW.status = 'reversed')
      THEN RAISE(ABORT, 'ERR_EXPENSE_INVALID_STATUS_TRANSITION')
    WHEN NEW.reversed_at IS NULL OR NEW.reversed_by_person_id IS NULL OR LENGTH(TRIM(COALESCE(NEW.reversal_reason, ''))) = 0
      THEN RAISE(ABORT, 'ERR_EXPENSE_REVERSAL_METADATA_REQUIRED')
  END;
END;

CREATE TRIGGER IF NOT EXISTS trg_expenses_prevent_delete
BEFORE DELETE ON expenses
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;
