-- Payroll Phase 0: close PostgREST gaps that the app already enforces in actions.
-- - Manager cannot INSERT pay lines or commission entries (runs/accruals use service role).
-- - Compensation SELECT is owner-only (bank / TIN / SSNIT no longer readable by managers via JWT).

-- ---------------------------------------------------------------------------
-- pay_run_lines: owner-only INSERT
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS pay_run_lines_owner_manager_insert ON pay_run_lines;

CREATE POLICY pay_run_lines_owner_insert ON pay_run_lines
  FOR INSERT
  WITH CHECK (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  );

-- ---------------------------------------------------------------------------
-- commission_entries: owner-only INSERT
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS commission_entries_owner_manager_insert ON commission_entries;

CREATE POLICY commission_entries_owner_insert ON commission_entries
  FOR INSERT
  WITH CHECK (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  );

-- ---------------------------------------------------------------------------
-- employee_compensation: owner-only SELECT (was owner+manager)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS employee_compensation_owner_manager_select ON employee_compensation;

CREATE POLICY employee_compensation_owner_select ON employee_compensation
  FOR SELECT
  USING (
    auth_role() = 'owner'
    AND hotel_id = auth_hotel_id()
  );

COMMENT ON POLICY pay_run_lines_owner_insert ON pay_run_lines IS
  'Managers create drafts via server actions (service role). PostgREST insert is owner-only.';
COMMENT ON POLICY commission_entries_owner_insert ON commission_entries IS
  'Housekeeping accrual and manual commissions use service role. PostgREST insert is owner-only.';
COMMENT ON POLICY employee_compensation_owner_select ON employee_compensation IS
  'Bank, TIN, and SSNIT are owner-only over PostgREST. Manager payroll UI uses service-role reads.';
