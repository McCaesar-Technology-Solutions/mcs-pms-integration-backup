-- A conversation member must not move a thread to another hotel or join a different thread.
-- Service role (server actions) may still change these columns. No JWT (database owner) may too.
-- Members may still rename a thread and bump updated_at, and may still move their own read cursor.

CREATE OR REPLACE FUNCTION public.reject_staff_conversation_rehome()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    IF NEW.hotel_id IS DISTINCT FROM OLD.hotel_id
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.dm_key IS DISTINCT FROM OLD.dm_key
      OR NEW.conversation_type IS DISTINCT FROM OLD.conversation_type
    THEN
      RAISE EXCEPTION 'Conversation hotel and identity are server-managed'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_staff_membership_repoint()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    IF NEW.conversation_id IS DISTINCT FROM OLD.conversation_id
      OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
    THEN
      RAISE EXCEPTION 'Conversation membership keys are server-managed'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.reject_staff_conversation_rehome() IS
  'Blocks anon and authenticated changes to hotel_id, created_by, dm_key, and conversation_type.';

COMMENT ON FUNCTION public.reject_staff_membership_repoint() IS
  'Blocks anon and authenticated changes to conversation_id and profile_id.';

REVOKE ALL ON FUNCTION public.reject_staff_conversation_rehome() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reject_staff_membership_repoint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reject_staff_conversation_rehome() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reject_staff_membership_repoint() TO authenticated, service_role;

DROP TRIGGER IF EXISTS staff_conversations_reject_rehome ON staff_conversations;
CREATE TRIGGER staff_conversations_reject_rehome
  BEFORE UPDATE ON staff_conversations
  FOR EACH ROW EXECUTE FUNCTION public.reject_staff_conversation_rehome();

DROP TRIGGER IF EXISTS staff_conversation_members_reject_repoint ON staff_conversation_members;
CREATE TRIGGER staff_conversation_members_reject_repoint
  BEFORE UPDATE ON staff_conversation_members
  FOR EACH ROW EXECUTE FUNCTION public.reject_staff_membership_repoint();

-- Table-level UPDATE would ignore a column lock. Leave name, updated_at, and the read cursor.
REVOKE UPDATE ON TABLE public.staff_conversations FROM anon, authenticated;
GRANT UPDATE (name, updated_at) ON TABLE public.staff_conversations TO authenticated;

REVOKE UPDATE ON TABLE public.staff_conversation_members FROM anon, authenticated;
GRANT UPDATE (last_read_at) ON TABLE public.staff_conversation_members TO authenticated;
