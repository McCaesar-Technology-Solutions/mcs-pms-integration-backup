-- CP-SEC-01 emergency privilege lockdown for transition_reservation_status.
--
-- PostgreSQL grants EXECUTE to PUBLIC on CREATE/REPLACE FUNCTION. Repo
-- migrations 051/053/078 revoke PUBLIC and grant service_role only, but any
-- REPLACE without the trailing REVOKE (or dashboard drift) re-opens the RPC
-- to anon/authenticated via PostgREST.
--
-- Application callers use createAdminClient() (service_role) only. Revoking
-- anon/authenticated does not change legitimate server workflows.
--
-- This migration does NOT rewrite the function body, alter reservation rows,
-- or change invoices/payments. Broader DEFINER auth redesign is deferred.

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS regproc
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'transition_reservation_status'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.regproc);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', r.regproc);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', r.regproc);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.regproc);
  END LOOP;
END $$;

-- Explicit baseline (078) signature — safe if the DO loop already ran.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'transition_reservation_status'
      AND pg_get_function_identity_arguments(p.oid) =
        'p_reservation_id uuid, p_hotel_id uuid, p_to_status text, p_event_type text, p_actor_id uuid, p_actor_role text, p_payload jsonb, p_room_status text, p_room_updated_by uuid, p_hold_source text, p_hold_minutes integer, p_expected_from text'
  ) THEN
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text
    ) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text
    ) FROM anon;
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text
    ) FROM authenticated;
    GRANT EXECUTE ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text
    ) TO service_role;
  END IF;
END $$;

-- Optional allocate-on-transition signature (website migrations 0001/0002).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'transition_reservation_status'
      AND pg_get_function_identity_arguments(p.oid) LIKE '%p_room_id uuid'
  ) THEN
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text, uuid
    ) FROM PUBLIC;
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text, uuid
    ) FROM anon;
    REVOKE ALL ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text, uuid
    ) FROM authenticated;
    GRANT EXECUTE ON FUNCTION public.transition_reservation_status(
      uuid, uuid, text, text, uuid, text, jsonb, text, uuid, text, integer, text, uuid
    ) TO service_role;
  END IF;
END $$;
