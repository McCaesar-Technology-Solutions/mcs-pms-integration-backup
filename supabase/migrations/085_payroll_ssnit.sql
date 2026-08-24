-- Ghana SSNIT on payroll: staff 5.5% (deducted from net), employer 13% (hotel cost).

ALTER TABLE pay_run_lines
  ADD COLUMN IF NOT EXISTS ssnit_employee numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (ssnit_employee >= 0),
  ADD COLUMN IF NOT EXISTS ssnit_employer numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (ssnit_employer >= 0);

ALTER TABLE pay_runs
  ADD COLUMN IF NOT EXISTS total_ssnit_employee numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (total_ssnit_employee >= 0),
  ADD COLUMN IF NOT EXISTS total_ssnit_employer numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (total_ssnit_employer >= 0);

COMMENT ON COLUMN pay_run_lines.ssnit_employee IS
  'Staff SSNIT 5.5% of basic pay; included in deductions / net.';
COMMENT ON COLUMN pay_run_lines.ssnit_employer IS
  'Employer SSNIT 13% of basic pay; hotel cost, not deducted from net.';
COMMENT ON COLUMN pay_runs.total_ssnit_employee IS
  'Sum of staff SSNIT on included pay lines.';
COMMENT ON COLUMN pay_runs.total_ssnit_employer IS
  'Sum of employer SSNIT on included pay lines.';
