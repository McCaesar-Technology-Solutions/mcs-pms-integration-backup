-- Staff JWTs do not read or write hotel data until this login's OTP is recorded.
-- auth_mfa_ok() matches mfa_verified_sessions.session_id to the GoTrue JWT session_id.
-- Service role bypasses RLS. Technicians without mfa_enabled pass. Everyone else needs a live row.
-- read_own_profile stays open so enroll and verify can load the signed-in row.

ALTER TABLE mfa_verified_sessions
  ADD COLUMN IF NOT EXISTS session_id text;

COMMENT ON COLUMN mfa_verified_sessions.session_id IS
  'GoTrue JWT session_id. auth_mfa_ok() requires this to equal auth.jwt()->>session_id. Rows left null do not pass.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_mfa_verified_sessions_user_session
  ON mfa_verified_sessions (user_id, session_id)
  WHERE session_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.auth_mfa_ok()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    auth.role() = 'service_role'
    OR (
      auth.uid() IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM profiles p
        WHERE p.id = auth.uid()
          AND (
            (p.role = 'technician' AND p.mfa_enabled IS NOT TRUE)
            OR EXISTS (
              SELECT 1
              FROM mfa_verified_sessions s
              WHERE s.user_id = p.id
                AND s.session_id IS NOT NULL
                AND s.session_id = (auth.jwt() ->> 'session_id')
                AND s.expires_at > now()
            )
          )
      )
    );
$$;

COMMENT ON FUNCTION public.auth_mfa_ok() IS
  'True for service_role, technicians who have not opted into MFA, and staff whose JWT session_id has a live mfa_verified_sessions row.';

REVOKE ALL ON FUNCTION public.auth_mfa_ok() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_mfa_ok() TO anon, authenticated, service_role;

-- Append auth_mfa_ok() to every public policy except the pre-OTP profile read.
CREATE TEMP TABLE mfa_gate_policies ON COMMIT DROP AS
SELECT
  p.polname,
  c.relname,
  p.polcmd,
  p.polpermissive,
  p.polroles,
  pg_get_expr(p.polqual, p.polrelid) AS using_src,
  pg_get_expr(p.polwithcheck, p.polrelid) AS check_src
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND p.polname <> 'read_own_profile'
  AND COALESCE(pg_get_expr(p.polqual, p.polrelid), '') NOT LIKE '%auth_mfa_ok()%'
  AND COALESCE(pg_get_expr(p.polwithcheck, p.polrelid), '') NOT LIKE '%auth_mfa_ok()%';

DO $$
DECLARE
  pol record;
  using_expr text;
  check_expr text;
  roles_sql text;
  permissive_sql text;
  command_sql text;
  create_sql text;
BEGIN
  FOR pol IN
    SELECT polname, relname, polcmd, polpermissive, polroles, using_src, check_src
    FROM mfa_gate_policies
  LOOP
    IF pol.polroles = ARRAY[0]::oid[] OR cardinality(pol.polroles) = 0 THEN
      roles_sql := 'PUBLIC';
    ELSE
      SELECT string_agg(quote_ident(r.rolname), ', ' ORDER BY r.rolname)
        INTO roles_sql
      FROM pg_roles r
      WHERE r.oid = ANY (pol.polroles);
      IF roles_sql IS NULL THEN
        roles_sql := 'PUBLIC';
      END IF;
    END IF;

    permissive_sql := CASE WHEN pol.polpermissive THEN 'PERMISSIVE' ELSE 'RESTRICTIVE' END;
    command_sql := CASE pol.polcmd
      WHEN 'r' THEN 'SELECT'
      WHEN 'a' THEN 'INSERT'
      WHEN 'w' THEN 'UPDATE'
      WHEN 'd' THEN 'DELETE'
      ELSE 'ALL'
    END;

    using_expr := pol.using_src;
    check_expr := pol.check_src;

    IF using_expr IS NOT NULL THEN
      using_expr := '(' || using_expr || ') AND public.auth_mfa_ok()';
    ELSIF pol.polcmd <> 'a' THEN
      using_expr := 'public.auth_mfa_ok()';
    END IF;

    IF check_expr IS NOT NULL THEN
      check_expr := '(' || check_expr || ') AND public.auth_mfa_ok()';
    ELSIF pol.polcmd = 'a' THEN
      check_expr := 'public.auth_mfa_ok()';
    ELSIF pol.polcmd IN ('w', '*') THEN
      -- Omitted WITH CHECK copies USING. Keep the hotel/role checks on the new row.
      check_expr := using_expr;
    END IF;

    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.polname, pol.relname);

    create_sql := format(
      'CREATE POLICY %I ON public.%I AS %s FOR %s TO %s',
      pol.polname,
      pol.relname,
      permissive_sql,
      command_sql,
      roles_sql
    );
    -- Expressions are catalog SQL, not format arguments (they may contain %).
    IF using_expr IS NOT NULL THEN
      create_sql := create_sql || ' USING (' || using_expr || ')';
    END IF;
    IF check_expr IS NOT NULL THEN
      create_sql := create_sql || ' WITH CHECK (' || check_expr || ')';
    END IF;

    EXECUTE create_sql;
  END LOOP;
END $$;
