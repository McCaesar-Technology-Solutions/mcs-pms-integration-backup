-- Payroll Phase 1: SSNIT rate overrides + statutory modes, commission % of room rate,
-- no overlapping pay periods.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- payroll_settings: SSNIT rates + when to apply SSNIT / PAYE
-- ---------------------------------------------------------------------------
ALTER TABLE payroll_settings
  ADD COLUMN IF NOT EXISTS ssnit_employee_rate numeric(6, 4) NOT NULL DEFAULT 0.055
    CHECK (ssnit_employee_rate >= 0 AND ssnit_employee_rate <= 1),
  ADD COLUMN IF NOT EXISTS ssnit_employer_rate numeric(6, 4) NOT NULL DEFAULT 0.13
    CHECK (ssnit_employer_rate >= 0 AND ssnit_employer_rate <= 1),
  ADD COLUMN IF NOT EXISTS ssnit_mode text NOT NULL DEFAULT 'when_number'
    CHECK (ssnit_mode IN ('always', 'when_number', 'never')),
  ADD COLUMN IF NOT EXISTS paye_mode text NOT NULL DEFAULT 'when_tin'
    CHECK (paye_mode IN ('always', 'when_tin', 'never'));

COMMENT ON COLUMN payroll_settings.ssnit_employee_rate IS
  'Staff SSNIT rate (default 5.5%). Hotel-overridable.';
COMMENT ON COLUMN payroll_settings.ssnit_employer_rate IS
  'Employer SSNIT rate (default 13%). Hotel-overridable.';
COMMENT ON COLUMN payroll_settings.ssnit_mode IS
  'always = every line; when_number = only if SSNIT number on file; never = off.';
COMMENT ON COLUMN payroll_settings.paye_mode IS
  'always = every line; when_tin = only if TIN on file; never = off. Bands stay GRA 2026 in code.';

-- ---------------------------------------------------------------------------
-- commission_rules: percent of fixed base or room nightly rate
-- ---------------------------------------------------------------------------
ALTER TABLE commission_rules
  ADD COLUMN IF NOT EXISTS percent_source text NOT NULL DEFAULT 'fixed'
    CHECK (percent_source IN ('fixed', 'room_nightly'));

COMMENT ON COLUMN commission_rules.percent_source IS
  'fixed = percent_base_amount; room_nightly = room.nightly_rate (or category default) at accrual.';

-- ---------------------------------------------------------------------------
-- pay_periods: reject overlapping date ranges per hotel
-- ---------------------------------------------------------------------------
ALTER TABLE pay_periods DROP CONSTRAINT IF EXISTS pay_periods_no_overlap;

ALTER TABLE pay_periods
  ADD CONSTRAINT pay_periods_no_overlap
  EXCLUDE USING gist (
    hotel_id WITH =,
    daterange(period_start, period_end, '[]') WITH &&
  );
