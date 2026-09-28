-- Pay-run figures are written by the service role.
-- Authenticated may still change status, notes, and line inclusion.
-- A missing JWT (database owner / SQL editor) may write amounts. anon and authenticated may not.

CREATE OR REPLACE FUNCTION public.reject_client_payroll_amount_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'pay_runs' THEN
    IF NEW.total_base IS DISTINCT FROM OLD.total_base
      OR NEW.total_commission IS DISTINCT FROM OLD.total_commission
      OR NEW.total_allowances IS DISTINCT FROM OLD.total_allowances
      OR NEW.total_deductions IS DISTINCT FROM OLD.total_deductions
      OR NEW.total_net IS DISTINCT FROM OLD.total_net
      OR NEW.total_ssnit_employee IS DISTINCT FROM OLD.total_ssnit_employee
      OR NEW.total_ssnit_employer IS DISTINCT FROM OLD.total_ssnit_employer
      OR NEW.total_paye IS DISTINCT FROM OLD.total_paye
      OR NEW.employee_count IS DISTINCT FROM OLD.employee_count
    THEN
      RAISE EXCEPTION 'Payroll figures are written by the server only'
        USING ERRCODE = '42501';
    END IF;
  ELSIF TG_TABLE_NAME = 'pay_run_lines' THEN
    IF NEW.base_pay IS DISTINCT FROM OLD.base_pay
      OR NEW.commission IS DISTINCT FROM OLD.commission
      OR NEW.allowances IS DISTINCT FROM OLD.allowances
      OR NEW.deductions IS DISTINCT FROM OLD.deductions
      OR NEW.net_pay IS DISTINCT FROM OLD.net_pay
      OR NEW.ssnit_employee IS DISTINCT FROM OLD.ssnit_employee
      OR NEW.ssnit_employer IS DISTINCT FROM OLD.ssnit_employer
      OR NEW.paye IS DISTINCT FROM OLD.paye
    THEN
      RAISE EXCEPTION 'Payroll line amounts are written by the server only'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.reject_client_payroll_amount_write() IS
  'Blocks anon and authenticated changes to pay-run totals and line amounts. Service role and sessions with no JWT pass.';

REVOKE ALL ON FUNCTION public.reject_client_payroll_amount_write() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_client_payroll_amount_write() TO authenticated, service_role;

DROP TRIGGER IF EXISTS pay_runs_reject_client_amount_write ON pay_runs;
CREATE TRIGGER pay_runs_reject_client_amount_write
  BEFORE UPDATE ON pay_runs
  FOR EACH ROW EXECUTE FUNCTION public.reject_client_payroll_amount_write();

DROP TRIGGER IF EXISTS pay_run_lines_reject_client_amount_write ON pay_run_lines;
CREATE TRIGGER pay_run_lines_reject_client_amount_write
  BEFORE UPDATE ON pay_run_lines
  FOR EACH ROW EXECUTE FUNCTION public.reject_client_payroll_amount_write();

-- Table-level UPDATE ignores a column REVOKE. Grant only the columns a signed-in user may change.
REVOKE UPDATE ON TABLE public.pay_runs FROM anon, authenticated;
GRANT UPDATE (
  status,
  notes,
  approved_by,
  approved_at,
  paid_by,
  paid_at,
  expense_id,
  updated_at
) ON TABLE public.pay_runs TO authenticated;

REVOKE UPDATE ON TABLE public.pay_run_lines FROM anon, authenticated;
GRANT UPDATE (
  status,
  override_reason,
  notes,
  worker_name,
  worker_role,
  worker_phone,
  updated_at
) ON TABLE public.pay_run_lines TO authenticated;

-- One statement recomputes header totals and changes status.
CREATE OR REPLACE FUNCTION public.apply_pay_run_status(
  p_run_id uuid,
  p_hotel_id uuid,
  p_status text,
  p_actor_id uuid,
  p_expense_id uuid DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_status text;
  next_row pay_runs%ROWTYPE;
BEGIN
  IF coalesce(auth.role(), '') IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Pay run status changes are service-role only'
      USING ERRCODE = '42501';
  END IF;

  IF p_status NOT IN ('approved', 'paid') THEN
    RAISE EXCEPTION 'Unsupported pay run status %', p_status
      USING ERRCODE = '22023';
  END IF;

  SELECT status INTO current_status
  FROM pay_runs
  WHERE id = p_run_id AND hotel_id = p_hotel_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_found');
  END IF;

  IF p_status = 'approved' AND current_status NOT IN ('draft', 'pending_approval') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_approvable', 'status', current_status);
  END IF;

  IF p_status = 'paid' AND current_status <> 'approved' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_approved', 'status', current_status);
  END IF;

  UPDATE pay_runs AS run
  SET
    total_base = totals.total_base,
    total_commission = totals.total_commission,
    total_allowances = totals.total_allowances,
    total_deductions = totals.total_deductions,
    total_net = totals.total_net,
    total_ssnit_employee = totals.total_ssnit_employee,
    total_ssnit_employer = totals.total_ssnit_employer,
    total_paye = totals.total_paye,
    employee_count = totals.employee_count,
    status = p_status,
    approved_by = CASE WHEN p_status = 'approved' THEN p_actor_id ELSE run.approved_by END,
    approved_at = CASE WHEN p_status = 'approved' THEN now() ELSE run.approved_at END,
    paid_by = CASE WHEN p_status = 'paid' THEN p_actor_id ELSE run.paid_by END,
    paid_at = CASE WHEN p_status = 'paid' THEN now() ELSE run.paid_at END,
    expense_id = CASE
      WHEN p_status = 'paid' THEN COALESCE(p_expense_id, run.expense_id)
      ELSE run.expense_id
    END,
    updated_at = now()
  FROM (
    SELECT
      ROUND(COALESCE(SUM(base_pay) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_base,
      ROUND(COALESCE(SUM(commission) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_commission,
      ROUND(COALESCE(SUM(allowances) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_allowances,
      ROUND(COALESCE(SUM(deductions) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_deductions,
      ROUND(COALESCE(SUM(net_pay) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_net,
      ROUND(COALESCE(SUM(ssnit_employee) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_ssnit_employee,
      ROUND(COALESCE(SUM(ssnit_employer) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_ssnit_employer,
      ROUND(COALESCE(SUM(paye) FILTER (WHERE status <> 'excluded'), 0), 2) AS total_paye,
      COUNT(*) FILTER (WHERE status <> 'excluded')::integer AS employee_count
    FROM pay_run_lines
    WHERE pay_run_id = p_run_id
      AND hotel_id = p_hotel_id
  ) AS totals
  WHERE run.id = p_run_id
    AND run.hotel_id = p_hotel_id
  RETURNING run.* INTO next_row;

  RETURN jsonb_build_object(
    'ok', true,
    'id', next_row.id,
    'status', next_row.status,
    'pay_period_id', next_row.pay_period_id,
    'expense_id', next_row.expense_id,
    'total_net', next_row.total_net,
    'total_deductions', next_row.total_deductions,
    'total_ssnit_employee', next_row.total_ssnit_employee,
    'total_ssnit_employer', next_row.total_ssnit_employer,
    'total_paye', next_row.total_paye,
    'employee_count', next_row.employee_count
  );
END;
$$;

COMMENT ON FUNCTION public.apply_pay_run_status(uuid, uuid, text, uuid, uuid) IS
  'Service role only. Recomputes pay-run totals from included lines in the same update as the status change.';

REVOKE ALL ON FUNCTION public.apply_pay_run_status(uuid, uuid, text, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_pay_run_status(uuid, uuid, text, uuid, uuid) TO service_role;
