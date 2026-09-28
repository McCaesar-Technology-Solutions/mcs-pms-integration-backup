-- Receptionists may read only the most recently issued invoice for their hotel.
-- Owners and managers keep their existing read policies.

CREATE OR REPLACE FUNCTION public.latest_hotel_invoice_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
  FROM invoices
  WHERE hotel_id = auth_hotel_id()
  ORDER BY issued_at DESC NULLS LAST, id DESC
  LIMIT 1
$$;

COMMENT ON FUNCTION public.latest_hotel_invoice_id() IS
  'Newest invoice id for the signed-in hotel. Used by receptionist invoice SELECT.';

REVOKE ALL ON FUNCTION public.latest_hotel_invoice_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.latest_hotel_invoice_id() TO authenticated;

DROP POLICY IF EXISTS "receptionist_read_invoices" ON invoices;

CREATE POLICY "receptionist_read_invoices" ON invoices
  FOR SELECT
  USING (
    auth_role() = 'receptionist'
    AND hotel_id = auth_hotel_id()
    AND id = public.latest_hotel_invoice_id()
  );

CREATE OR REPLACE FUNCTION public.app_schema_revision()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT '099'::text;
$$;
