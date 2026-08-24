-- Ghana PAYE on payroll: progressive GRA 2026 bands on chargeable income (gross − staff SSNIT).

ALTER TABLE pay_run_lines
  ADD COLUMN IF NOT EXISTS paye numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (paye >= 0);

ALTER TABLE pay_runs
  ADD COLUMN IF NOT EXISTS total_paye numeric(12, 2) NOT NULL DEFAULT 0
    CHECK (total_paye >= 0);

COMMENT ON COLUMN pay_run_lines.paye IS
  'PAYE withheld from net; chargeable income is gross cash less staff SSNIT 5.5%.';
COMMENT ON COLUMN pay_runs.total_paye IS
  'Sum of PAYE on included pay lines.';
