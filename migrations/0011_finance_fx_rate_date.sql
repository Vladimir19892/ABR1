-- Stage 7: Add explicit FX exchange rate date (`fx_rate_date`) for non-TRY ledger entries.
-- Strictly additive ALTER TABLE statements so immutable update triggers from 0008 remain intact;
-- historical rows fall back to their document/operation date on read.

ALTER TABLE charges ADD COLUMN fx_rate_date TEXT;
ALTER TABLE payments ADD COLUMN fx_rate_date TEXT;
ALTER TABLE expenses ADD COLUMN fx_rate_date TEXT;
