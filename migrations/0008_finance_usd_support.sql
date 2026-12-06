-- Phase 2 Currency Correction: Add USD support to finance ledger CHECK constraints
-- Strictly additive migration. Does NOT modify 0007_finance_ledger.sql or require PRAGMA foreign_keys = OFF.
-- Preserves all existing financial records, primary/foreign keys, indexes, triggers, and payment_allocations links.

-- 1. Snapshot existing ledger rows before dropping child/parent tables
CREATE TABLE _mig0008_allocations_bak AS
SELECT id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at, reversed_at
FROM payment_allocations;

CREATE TABLE _mig0008_charges_bak AS
SELECT id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
       original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
       status, voided_at, voided_by_person_id, void_reason,
       created_by_person_id, created_at, updated_at
FROM charges;

CREATE TABLE _mig0008_payments_bak AS
SELECT id, receipt_code, apartment_id, payment_date, period_key, method, comment,
       original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
       status, reversed_at, reversed_by_person_id, reversal_reason,
       created_by_person_id, created_at, updated_at
FROM payments;

CREATE TABLE _mig0008_expenses_bak AS
SELECT id, expense_code, category_code, expense_date, period_key, title, comment, method,
       original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
       status, reversed_at, reversed_by_person_id, reversal_reason,
       created_by_person_id, created_at, updated_at
FROM expenses;

-- 2. Drop child table first so no remaining FK references block parent table rebuilds
DROP TABLE payment_allocations;
DROP TABLE charges;
DROP TABLE payments;
DROP TABLE expenses;

-- 3. Rebuild charges with USD CHECK constraint, data, indexes, and triggers
CREATE TABLE charges (
  id TEXT PRIMARY KEY,
  charge_code TEXT NOT NULL UNIQUE,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  charge_kind TEXT NOT NULL CHECK (charge_kind IN ('monthly_aidat', 'additional', 'adjustment')),
  period_key TEXT NOT NULL,
  due_date TEXT NOT NULL,
  title TEXT NOT NULL,
  comment TEXT,
  batch_id TEXT,
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'USD', 'EUR', 'GBP')),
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

INSERT INTO charges (
  id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, voided_at, voided_by_person_id, void_reason,
  created_by_person_id, created_at, updated_at
)
SELECT
  id, charge_code, apartment_id, charge_kind, period_key, due_date, title, comment, batch_id,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, voided_at, voided_by_person_id, void_reason,
  created_by_person_id, created_at, updated_at
FROM _mig0008_charges_bak;

CREATE UNIQUE INDEX idx_charges_unique_monthly_aidat
  ON charges(apartment_id, period_key)
  WHERE charge_kind = 'monthly_aidat' AND status = 'active';

CREATE INDEX idx_charges_apt_fifo
  ON charges(apartment_id, status, due_date ASC, period_key ASC, created_at ASC, id ASC);

CREATE INDEX idx_charges_period
  ON charges(period_key, status);

CREATE TRIGGER trg_charges_require_state_insert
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

CREATE TRIGGER trg_charges_immutable_update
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

CREATE TRIGGER trg_charges_prevent_delete
BEFORE DELETE ON charges
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 4. Rebuild payments with USD CHECK constraint, data, indexes, and triggers
CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  receipt_code TEXT NOT NULL UNIQUE,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  payment_date TEXT NOT NULL,
  period_key TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
  comment TEXT,
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'USD', 'EUR', 'GBP')),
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

INSERT INTO payments (
  id, receipt_code, apartment_id, payment_date, period_key, method, comment,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, reversed_at, reversed_by_person_id, reversal_reason,
  created_by_person_id, created_at, updated_at
)
SELECT
  id, receipt_code, apartment_id, payment_date, period_key, method, comment,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, reversed_at, reversed_by_person_id, reversal_reason,
  created_by_person_id, created_at, updated_at
FROM _mig0008_payments_bak;

CREATE INDEX idx_payments_apt_fifo
  ON payments(apartment_id, status, payment_date ASC, created_at ASC, id ASC);

CREATE INDEX idx_payments_period
  ON payments(period_key, status);

CREATE TRIGGER trg_payments_require_state_insert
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

CREATE TRIGGER trg_payments_immutable_update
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

CREATE TRIGGER trg_payments_prevent_delete
BEFORE DELETE ON payments
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 5. Rebuild payment_allocations bound to the rebuilt payments and charges tables
CREATE TABLE payment_allocations (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  charge_id TEXT NOT NULL REFERENCES charges(id) ON DELETE RESTRICT,
  apartment_id TEXT NOT NULL REFERENCES apartment_finance_state(apartment_id) ON DELETE RESTRICT,
  amount_try_kurus INTEGER NOT NULL CHECK (amount_try_kurus > 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'reversed')),
  created_at TEXT NOT NULL,
  reversed_at TEXT
);

INSERT INTO payment_allocations (
  id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at, reversed_at
)
SELECT
  id, payment_id, charge_id, apartment_id, amount_try_kurus, status, created_at, reversed_at
FROM _mig0008_allocations_bak;

CREATE UNIQUE INDEX idx_alloc_unique_active_pair
  ON payment_allocations(payment_id, charge_id)
  WHERE status = 'active';

CREATE INDEX idx_alloc_payment
  ON payment_allocations(payment_id, status);

CREATE INDEX idx_alloc_charge
  ON payment_allocations(charge_id, status);

CREATE INDEX idx_alloc_apt
  ON payment_allocations(apartment_id, status);

CREATE TRIGGER trg_allocations_validate_insert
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

CREATE TRIGGER trg_allocations_immutable_update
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

CREATE TRIGGER trg_allocations_prevent_delete
BEFORE DELETE ON payment_allocations
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 6. Rebuild expenses with USD CHECK constraint, data, index, and triggers
CREATE TABLE expenses (
  id TEXT PRIMARY KEY,
  expense_code TEXT NOT NULL UNIQUE,
  category_code TEXT NOT NULL REFERENCES expense_categories(code) ON DELETE RESTRICT,
  expense_date TEXT NOT NULL,
  period_key TEXT NOT NULL,
  title TEXT NOT NULL,
  comment TEXT,
  method TEXT NOT NULL CHECK (method IN ('bank_transfer', 'cash', 'card', 'other')),
  original_currency TEXT NOT NULL CHECK (original_currency IN ('TRY', 'USD', 'EUR', 'GBP')),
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

INSERT INTO expenses (
  id, expense_code, category_code, expense_date, period_key, title, comment, method,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, reversed_at, reversed_by_person_id, reversal_reason,
  created_by_person_id, created_at, updated_at
)
SELECT
  id, expense_code, category_code, expense_date, period_key, title, comment, method,
  original_currency, original_amount_minor, exchange_rate_micros, amount_try_kurus,
  status, reversed_at, reversed_by_person_id, reversal_reason,
  created_by_person_id, created_at, updated_at
FROM _mig0008_expenses_bak;

CREATE INDEX idx_expenses_period
  ON expenses(period_key, status, expense_date DESC);

CREATE TRIGGER trg_expenses_immutable_update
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

CREATE TRIGGER trg_expenses_prevent_delete
BEFORE DELETE ON expenses
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'ERR_FINANCE_DELETE_FORBIDDEN');
END;

-- 7. Clean up temporary migration snapshot tables
DROP TABLE _mig0008_allocations_bak;
DROP TABLE _mig0008_charges_bak;
DROP TABLE _mig0008_payments_bak;
DROP TABLE _mig0008_expenses_bak;
