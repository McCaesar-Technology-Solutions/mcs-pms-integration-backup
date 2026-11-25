#!/usr/bin/env bash
# CP-SEC-01 — disposable privilege lockdown regression (local only).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
export PGPORT="${PGPORT:-55322}"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGUSER="${PGUSER:-postgres}"
export PGPASSWORD="${PGPASSWORD:-postgres}"
DB="${CPSEC01_DB:-a05sec01}"
MIG="$ROOT/supabase/migrations/20261125100000_transition_rpc_execute_lockdown.sql"

psqlq() { "$PGBIN/psql" -d "$DB" -v ON_ERROR_STOP=1 -X "$@"; }
clean() { tr -d '[:space:]'; }

echo "== recreate $DB =="
"$PGBIN/psql" -d postgres -v ON_ERROR_STOP=1 -X <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS $DB;
CREATE DATABASE $DB;
SQL

psqlq <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$ BEGIN
  CREATE ROLE anon NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE ROLE authenticated NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE ROLE service_role NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE hotels (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
CREATE TABLE rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES hotels(id),
  status text NOT NULL DEFAULT 'available',
  updated_by uuid,
  updated_at timestamptz
);
CREATE TABLE reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hotel_id uuid NOT NULL REFERENCES hotels(id),
  room_id uuid REFERENCES rooms(id),
  status text NOT NULL,
  guest_name text NOT NULL DEFAULT 'Guest',
  checked_in_at timestamptz,
  checked_out_at timestamptz,
  folio_locked boolean NOT NULL DEFAULT false
);
CREATE TABLE reservation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES reservations(id),
  hotel_id uuid NOT NULL,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  actor_id uuid,
  actor_role text,
  payload jsonb DEFAULT '{}'::jsonb
);
CREATE TABLE reservation_holds (
  reservation_id uuid PRIMARY KEY REFERENCES reservations(id),
  expires_at timestamptz NOT NULL,
  hold_source text,
  released_at timestamptz
);

CREATE OR REPLACE FUNCTION transition_reservation_status(
  p_reservation_id uuid,
  p_hotel_id uuid,
  p_to_status text,
  p_event_type text,
  p_actor_id uuid DEFAULT NULL,
  p_actor_role text DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb,
  p_room_status text DEFAULT NULL,
  p_room_updated_by uuid DEFAULT NULL,
  p_hold_source text DEFAULT NULL,
  p_hold_minutes integer DEFAULT NULL,
  p_expected_from text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row reservations%ROWTYPE;
  v_from text;
  v_event_id uuid;
  v_now timestamptz := now();
  v_expires timestamptz;
BEGIN
  SELECT * INTO v_row FROM reservations WHERE id = p_reservation_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND');
  END IF;
  IF v_row.hotel_id IS DISTINCT FROM p_hotel_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'HOTEL_MISMATCH');
  END IF;
  v_from := v_row.status;
  IF v_from = p_to_status THEN
    RETURN jsonb_build_object('success', true, 'idempotent', true, 'from_status', v_from);
  END IF;
  IF p_expected_from IS NOT NULL AND v_from IS DISTINCT FROM p_expected_from THEN
    RETURN jsonb_build_object('success', false, 'code', 'CONCURRENT_MODIFICATION');
  END IF;
  UPDATE reservations SET status = p_to_status WHERE id = p_reservation_id;
  INSERT INTO reservation_events (
    reservation_id, hotel_id, event_type, from_status, to_status, actor_id, actor_role, payload
  ) VALUES (
    p_reservation_id, p_hotel_id, p_event_type, v_from, p_to_status, p_actor_id, p_actor_role, p_payload
  ) RETURNING id INTO v_event_id;
  IF p_to_status = 'provisional' AND p_hold_source IS NOT NULL AND p_hold_minutes IS NOT NULL THEN
    v_expires := v_now + make_interval(mins => p_hold_minutes);
    INSERT INTO reservation_holds (reservation_id, expires_at, hold_source)
    VALUES (p_reservation_id, v_expires, p_hold_source)
    ON CONFLICT (reservation_id) DO UPDATE
      SET expires_at = EXCLUDED.expires_at, hold_source = EXCLUDED.hold_source, released_at = NULL;
  END IF;
  IF p_to_status IN ('confirmed', 'released', 'cancelled', 'no_show') THEN
    UPDATE reservation_holds
    SET released_at = COALESCE(released_at, v_now)
    WHERE reservation_id = p_reservation_id AND released_at IS NULL;
  END IF;
  RETURN jsonb_build_object('success', true, 'event_id', v_event_id, 'from_status', v_from);
END;
$$;
SQL

SIG='transition_reservation_status(uuid,uuid,text,text,uuid,text,jsonb,text,uuid,text,integer,text)'

echo "== Phase A: before lockdown (PUBLIC grant drift) =="
ANON_BEFORE=$(psqlq -tAqc "select has_function_privilege('anon', '$SIG', 'EXECUTE');" | clean)
AUTH_BEFORE=$(psqlq -tAqc "select has_function_privilege('authenticated', '$SIG', 'EXECUTE');" | clean)
test "$ANON_BEFORE" = "t"
test "$AUTH_BEFORE" = "t"
echo "PASS anon+authenticated can EXECUTE before lockdown"

HOTEL=$(psqlq -tAqc "insert into hotels default values returning id;" | clean)
HOTEL2=$(psqlq -tAqc "insert into hotels default values returning id;" | clean)
ROOM=$(psqlq -tAqc "insert into rooms (hotel_id) values ('$HOTEL'::uuid) returning id;" | clean)
RES=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'provisional') returning id;" | clean)

# Anonymous SET ROLE can call DEFINER and mutate (exploit simulation)
set +e
EXPLOIT=$(psqlq -tAqc "
set local role anon;
select transition_reservation_status(
  '$RES'::uuid, '$HOTEL'::uuid, 'cancelled', 'cancellation_applied',
  '11111111-1111-4111-8111-111111111111'::uuid, 'owner', '{}'::jsonb,
  null, null, null, null, 'provisional'
)->>'success';
" 2>&1)
set -e
echo "$EXPLOIT" | grep -Eq '^(t|true)$'
echo "PASS pre-lockdown anon can cancel (exploit reproduced)"

echo "== Phase B: apply lockdown migration =="
psqlq -f "$MIG" >/tmp/cp-sec-01-mig.log

ANON_AFTER=$(psqlq -tAqc "select has_function_privilege('anon', '$SIG', 'EXECUTE');" | clean)
AUTH_AFTER=$(psqlq -tAqc "select has_function_privilege('authenticated', '$SIG', 'EXECUTE');" | clean)
SVC_AFTER=$(psqlq -tAqc "select has_function_privilege('service_role', '$SIG', 'EXECUTE');" | clean)
test "$ANON_AFTER" = "f"
test "$AUTH_AFTER" = "f"
test "$SVC_AFTER" = "t"
echo "PASS privileges: anon=f authenticated=f service_role=t"

set +e
DENY_ANON=$(psqlq -tAqc "
set local role anon;
select transition_reservation_status(
  '$RES'::uuid, '$HOTEL'::uuid, 'confirmed', 'hold_converted',
  null, 'receptionist', '{}'::jsonb, null, null, null, null, 'provisional'
);
" 2>&1)
DENY_ANON_RC=$?
set -e
test "$DENY_ANON_RC" -ne 0
echo "$DENY_ANON" | grep -qi 'permission denied'
echo "PASS anon invocation denied"

set +e
DENY_AUTH=$(psqlq -tAqc "
set local role authenticated;
select transition_reservation_status(
  '$RES'::uuid, '$HOTEL'::uuid, 'confirmed', 'hold_converted',
  null, 'manager', '{}'::jsonb, null, null, null, null, 'provisional'
);
" 2>&1)
DENY_AUTH_RC=$?
set -e
test "$DENY_AUTH_RC" -ne 0
echo "$DENY_AUTH" | grep -qi 'permission denied'
echo "PASS authenticated invocation denied"

# Reset status for service_role success path (may already be cancelled)
psqlq -tAqc "update reservations set status='provisional' where id='$RES'::uuid;" >/dev/null
SVC_OK=$(psqlq -tAqc "
set local role service_role;
select transition_reservation_status(
  '$RES'::uuid, '$HOTEL'::uuid, 'confirmed', 'hold_converted',
  '22222222-2222-4222-8222-222222222222'::uuid, 'receptionist', '{}'::jsonb,
  null, null, null, null, 'provisional'
)->>'success';
" | clean)
test "$SVC_OK" = "t" -o "$SVC_OK" = "true"
ACTOR=$(psqlq -tAqc "select actor_role from reservation_events where reservation_id='$RES'::uuid order by id desc limit 1;" | clean)
test "$ACTOR" = "receptionist"
echo "PASS service_role receptionist confirm succeeds; audit role recorded from server args"

# Cross-hotel: function still returns HOTEL_MISMATCH when service_role supplies wrong hotel
RES2=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'provisional') returning id;" | clean)
CROSS=$(psqlq -tAqc "
set local role service_role;
select transition_reservation_status(
  '$RES2'::uuid, '$HOTEL2'::uuid, 'confirmed', 'hold_converted',
  null, 'owner', '{}'::jsonb, null, null, null, null, 'provisional'
)->>'code';
" | clean)
test "$CROSS" = "HOTEL_MISMATCH"
echo "PASS cross-hotel hotel_id mismatch still denied inside function"

# Manager cancel via service_role
MGR=$(psqlq -tAqc "
set local role service_role;
select transition_reservation_status(
  '$RES'::uuid, '$HOTEL'::uuid, 'cancelled', 'cancellation_applied',
  '33333333-3333-4333-8333-333333333333'::uuid, 'manager', '{}'::jsonb,
  null, null, null, null, 'confirmed'
)->>'success';
" | clean)
test "$MGR" = "t" -o "$MGR" = "true"
echo "PASS service_role manager cancel succeeds"

# Hold behavior
HOLD_RES=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'inquiry') returning id;" | clean)
HOLD_OK=$(psqlq -tAqc "
set local role service_role;
select transition_reservation_status(
  '$HOLD_RES'::uuid, '$HOTEL'::uuid, 'provisional', 'hold_placed',
  null, 'receptionist', '{}'::jsonb, null, null, 'front_desk', 30, 'inquiry'
)->>'success';
" | clean)
test "$HOLD_OK" = "t" -o "$HOLD_OK" = "true"
HOLD_ROW=$(psqlq -tAqc "select count(*)::text from reservation_holds where reservation_id='$HOLD_RES'::uuid and released_at is null;" | clean)
test "$HOLD_ROW" = "1"
echo "PASS provisional hold insert still works under service_role"

echo "ALL CP-SEC-01 disposable lockdown checks passed on $DB"
