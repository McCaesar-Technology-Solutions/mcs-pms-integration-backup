-- Payroll Phase 2: SSNIT insurable ceiling, provident relief, advances,
-- booking/maintenance commission triggers, dual-approval preference.

-- ---------------------------------------------------------------------------
-- payroll_settings: SSNIT ceiling + require submit before approve
-- ---------------------------------------------------------------------------
ALTER TABLE payroll_settings
  ADD COLUMN IF NOT EXISTS ssnit_max_insurable numeric(12, 2) NOT NULL DEFAULT 69000
    CHECK (ssnit_max_insurable >= 0),
  ADD COLUMN IF NOT EXISTS ssnit_min_insurable numeric(12, 2) NOT NULL DEFAULT 587.80
    CHECK (ssnit_min_insurable >= 0),
  ADD COLUMN IF NOT EXISTS require_submit_before_approve boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN payroll_settings.ssnit_max_insurable IS
  'Monthly max insurable basic for SSNIT (2026 default ₵69,000). Scaled for weekly/biweekly.';
COMMENT ON COLUMN payroll_settings.ssnit_min_insurable IS
  'Monthly min insurable basic for SSNIT (2026 default ₵587.80). Scaled for weekly/biweekly.';
COMMENT ON COLUMN payroll_settings.require_submit_before_approve IS
  'When true, owners cannot approve a draft until a manager (or owner) has submitted it.';

-- ---------------------------------------------------------------------------
-- employee_compensation: provident / PAYE relief rate (0–16.5% of basic)
-- ---------------------------------------------------------------------------
ALTER TABLE employee_compensation
  ADD COLUMN IF NOT EXISTS provident_rate numeric(6, 4) NOT NULL DEFAULT 0
    CHECK (provident_rate >= 0 AND provident_rate <= 0.165);

COMMENT ON COLUMN employee_compensation.provident_rate IS
  'Employee provident / Tier-3 style contribution as fraction of basic (max 16.5%). Reduces PAYE chargeable income.';

-- ---------------------------------------------------------------------------
-- commission_rules / entries: booking + maintenance triggers
-- ---------------------------------------------------------------------------
ALTER TABLE commission_rules DROP CONSTRAINT IF EXISTS commission_rules_trigger_check;
ALTER TABLE commission_rules
  ADD CONSTRAINT commission_rules_trigger_check
  CHECK (trigger IN (
    'housekeeping_complete',
    'manual',
    'reservation_created',
    'complaint_resolved'
  ));

ALTER TABLE commission_entries DROP CONSTRAINT IF EXISTS commission_entries_source_type_check;
ALTER TABLE commission_entries
  ADD CONSTRAINT commission_entries_source_type_check
  CHECK (source_type IN (
    'housekeeping_task',
    'manual',
    'reservation',
    'complaint'
  ));

-- ---------------------------------------------------------------------------
-- payroll_advances: salary advances recovered on a later pay line
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payroll_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
  profile_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  compensation_id uuid REFERENCES employee_compensation(id) ON DELETE SET NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  description text NOT NULL,
  issued_on date NOT NULL DEFAULT CURRENT_DATE,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'recovered', 'void')),
  recovered_pay_run_line_id uuid REFERENCES pay_run_lines(id) ON DELETE SET NULL,
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payroll_advances_worker_check CHECK (
    profile_id IS NOT NULL OR compensation_id IS NOT NULL
  )
);

CREATE INDEX IF NOT EXISTS idx_payroll_advances_hotel_status
  ON payroll_advances (hotel_id, status, issued_on);

CREATE INDEX IF NOT EXISTS idx_payroll_advances_profile
  ON payroll_advances (hotel_id, profile_id)
  WHERE profile_id IS NOT NULL;

ALTER TABLE payroll_advances ENABLE ROW LEVEL SECURITY;

CREATE POLICY payroll_advances_owner_select ON payroll_advances
  FOR SELECT
  USING (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  );

CREATE POLICY payroll_advances_owner_write ON payroll_advances
  FOR ALL
  USING (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  )
  WITH CHECK (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  );

-- Managers can see that advances exist on the draft (amounts only via admin path);
-- no direct PostgREST write for managers.
CREATE POLICY payroll_advances_manager_select ON payroll_advances
  FOR SELECT
  USING (
    auth_role() = 'manager'
    AND hotel_id = auth_hotel_id()
  );
