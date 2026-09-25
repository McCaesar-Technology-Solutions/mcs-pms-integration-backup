-- Payroll-only people: name, job title, and phone without a software profile or invite.

ALTER TABLE employee_compensation
  ALTER COLUMN profile_id DROP NOT NULL;

ALTER TABLE employee_compensation
  ADD COLUMN IF NOT EXISTS display_name text,
  ADD COLUMN IF NOT EXISTS job_title text,
  ADD COLUMN IF NOT EXISTS phone text;

ALTER TABLE employee_compensation
  DROP CONSTRAINT IF EXISTS employee_compensation_identity_check;

ALTER TABLE employee_compensation
  ADD CONSTRAINT employee_compensation_identity_check CHECK (
    profile_id IS NOT NULL
    OR (
      display_name IS NOT NULL
      AND length(btrim(display_name)) > 0
      AND job_title IS NOT NULL
      AND length(btrim(job_title)) > 0
      AND phone IS NOT NULL
      AND length(btrim(phone)) > 0
    )
  );

-- One payroll-only phone per hotel. Software profiles are not in this index.
CREATE UNIQUE INDEX IF NOT EXISTS employee_compensation_offsystem_phone_unique
  ON employee_compensation (hotel_id, phone)
  WHERE profile_id IS NULL AND phone IS NOT NULL;

ALTER TABLE pay_run_lines
  ALTER COLUMN profile_id DROP NOT NULL;

ALTER TABLE pay_run_lines
  ADD COLUMN IF NOT EXISTS compensation_id uuid REFERENCES employee_compensation(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS worker_name text,
  ADD COLUMN IF NOT EXISTS worker_role text,
  ADD COLUMN IF NOT EXISTS worker_phone text;

ALTER TABLE pay_run_lines DROP CONSTRAINT IF EXISTS pay_run_lines_run_profile_unique;

CREATE UNIQUE INDEX IF NOT EXISTS pay_run_lines_run_profile_unique
  ON pay_run_lines (pay_run_id, profile_id)
  WHERE profile_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS pay_run_lines_run_compensation_unique
  ON pay_run_lines (pay_run_id, compensation_id)
  WHERE compensation_id IS NOT NULL;

ALTER TABLE pay_run_lines DROP CONSTRAINT IF EXISTS pay_run_lines_identity_check;

ALTER TABLE pay_run_lines
  ADD CONSTRAINT pay_run_lines_identity_check CHECK (
    profile_id IS NOT NULL
    OR compensation_id IS NOT NULL
    OR (worker_name IS NOT NULL AND length(btrim(worker_name)) > 0)
  );

UPDATE pay_run_lines AS line
SET
  worker_name = profile.name,
  worker_role = profile.role
FROM profiles AS profile
WHERE line.profile_id = profile.id
  AND line.worker_name IS NULL;

UPDATE pay_run_lines AS line
SET compensation_id = compensation.id
FROM employee_compensation AS compensation
WHERE line.profile_id = compensation.profile_id
  AND line.compensation_id IS NULL;

COMMENT ON COLUMN employee_compensation.profile_id IS
  'Software account when set. Null for payroll-only staff who are not invited into the app.';
COMMENT ON COLUMN employee_compensation.display_name IS
  'Name for payroll-only staff. Software accounts use profiles.name.';
COMMENT ON COLUMN pay_run_lines.worker_name IS
  'Snapshot of the payee name so paid history survives compensation deletion.';
