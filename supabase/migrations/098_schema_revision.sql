-- Ready check proves the latest migration is applied.
-- Service role only. Returns the revision string the app expects.

CREATE OR REPLACE FUNCTION public.app_schema_revision()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT '098'::text;
$$;

COMMENT ON FUNCTION public.app_schema_revision() IS
  'Schema revision for /api/ready. Bump the returned text when the migration ceiling changes.';

REVOKE ALL ON FUNCTION public.app_schema_revision() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_schema_revision() TO service_role;
