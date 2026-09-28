-- Money rows are written by the service role inside server actions.
-- Authenticated PostgREST can still read stays, charges, and payment records.
-- A missing JWT (database owner / SQL editor) may write. anon and authenticated may not.
-- Room status updates stay on the signed-in user. Rate columns do not.

DROP POLICY IF EXISTS "manager_manage_reservations" ON reservations;
DROP POLICY IF EXISTS "staff_manage_guest_charges" ON guest_charges;
DROP POLICY IF EXISTS "owner_manage_payment_records" ON payment_records;
DROP POLICY IF EXISTS "manager_insert_rooms" ON rooms;

CREATE OR REPLACE FUNCTION public.reject_client_money_write()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'This table is written by the server only'
      USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.reject_client_money_write() IS
  'Blocks anon and authenticated writes. Service role and sessions with no JWT (database owner) pass.';

REVOKE ALL ON FUNCTION public.reject_client_money_write() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_client_money_write() TO authenticated, service_role;

DROP TRIGGER IF EXISTS reservations_reject_client_write ON reservations;
CREATE TRIGGER reservations_reject_client_write
  BEFORE INSERT OR UPDATE OR DELETE ON reservations
  FOR EACH ROW EXECUTE FUNCTION public.reject_client_money_write();

DROP TRIGGER IF EXISTS guest_charges_reject_client_write ON guest_charges;
CREATE TRIGGER guest_charges_reject_client_write
  BEFORE INSERT OR UPDATE OR DELETE ON guest_charges
  FOR EACH ROW EXECUTE FUNCTION public.reject_client_money_write();

DROP TRIGGER IF EXISTS payment_records_reject_client_write ON payment_records;
CREATE TRIGGER payment_records_reject_client_write
  BEFORE INSERT OR UPDATE OR DELETE ON payment_records
  FOR EACH ROW EXECUTE FUNCTION public.reject_client_money_write();

-- Table-level UPDATE would ignore a column revoke. Replace it with status columns only.
REVOKE INSERT, UPDATE ON TABLE public.rooms FROM anon, authenticated;
GRANT UPDATE (status, updated_at, updated_by) ON TABLE public.rooms TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.room_categories FROM anon, authenticated;
