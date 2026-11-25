#!/usr/bin/env bash
# CP-A05.33 — disposable RPC signature regression (baseline vs migrated).
# Uses local Postgres only. Never touches hosted production.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-/opt/homebrew/opt/postgresql@16/bin}"
export PGPORT="${PGPORT:-55322}"
export PGHOST="${PGHOST:-127.0.0.1}"
export PGUSER="${PGUSER:-postgres}"
export PGPASSWORD="${PGPASSWORD:-postgres}"
DB="${CPA0533_DB:-a0533_rpc}"
SQL_BOOT="$ROOT/scripts/cp-a05-33-transition-rpc-compat.sql"
MIG1="$ROOT/supabase/migrations/20261112000001_allocate_room_on_transition.sql"
MIG2="$ROOT/supabase/migrations/20261112000002_transition_room_hotel_guard.sql"

psqlq() { "$PGBIN/psql" -d "$DB" -v ON_ERROR_STOP=1 -X "$@"; }

echo "== recreate disposable $DB =="
"$PGBIN/psql" -d postgres -v ON_ERROR_STOP=1 -X <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid();
DROP DATABASE IF EXISTS $DB;
CREATE DATABASE $DB;
SQL

psqlq -f "$SQL_BOOT"

clean() { tr -d '[:space:]'; }
HOTEL=$(psqlq -tAqc "insert into hotels default values returning id;" | clean)
ROOM=$(psqlq -tAqc "insert into rooms (hotel_id) values ('$HOTEL'::uuid) returning id;" | clean)
ROOM2=$(psqlq -tAqc "insert into rooms (hotel_id) values ('$HOTEL'::uuid) returning id;" | clean)
STAFF_RES=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'provisional') returning id;" | clean)
WEB_RES=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, null, 'inquiry') returning id;" | clean)

echo "== Phase A: baseline RPC (no p_room_id) =="

STAFF_OUT=$(psqlq -tAqc "
select transition_reservation_status(
  '$STAFF_RES'::uuid, '$HOTEL'::uuid, 'confirmed', 'hold_converted',
  null, 'receptionist', '{}'::jsonb, null, null, null, null, 'provisional'
)->>'success';
" | clean)
test "$STAFF_OUT" = "t" -o "$STAFF_OUT" = "true"
echo "PASS staff provisional→confirmed without p_room_id (baseline)"

set +e
BAD=$(psqlq -tAqc "
select transition_reservation_status(
  '$WEB_RES'::uuid, '$HOTEL'::uuid, 'confirmed', 'direct_confirmed',
  null, 'system', '{}'::jsonb, null, null, null, null, 'inquiry', '$ROOM2'::uuid
);
" 2>&1)
BAD_RC=$?
set -e
if [[ $BAD_RC -eq 0 ]]; then
  echo "FAIL expected baseline call with p_room_id to error; got: $BAD"
  exit 1
fi
echo "PASS baseline rejects named p_room_id (function signature mismatch)"

CANCEL_RES=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'confirmed') returning id;" | clean)
CANCEL_OUT=$(psqlq -tAqc "
select transition_reservation_status(
  '$CANCEL_RES'::uuid, '$HOTEL'::uuid, 'cancelled', 'cancellation_applied',
  null, 'manager', '{}'::jsonb, null, null, null, null, 'confirmed'
)->>'success';
" | clean)
test "$CANCEL_OUT" = "t" -o "$CANCEL_OUT" = "true"
echo "PASS staff confirmed→cancelled without p_room_id (baseline)"

echo "== Phase B: apply integration migrations =="
# DROP in 0001 targets the 12-arg baseline; then creates 13-arg with p_room_id.
psqlq -f "$MIG1" >/tmp/a0533-mig1.log
psqlq -f "$MIG2" >/tmp/a0533-mig2.log

STAFF2=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, '$ROOM'::uuid, 'provisional') returning id;" | clean)
STAFF2_OUT=$(psqlq -tAqc "
select transition_reservation_status(
  '$STAFF2'::uuid, '$HOTEL'::uuid, 'confirmed', 'hold_converted',
  null, 'receptionist', '{}'::jsonb, null, null, null, null, 'provisional'
)->>'success';
" | clean)
test "$STAFF2_OUT" = "t" -o "$STAFF2_OUT" = "true"
echo "PASS staff provisional→confirmed omitting p_room_id (migrated; default null)"

WEB2=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, null, 'inquiry') returning id;" | clean)
WEB2_JSON=$(psqlq -tAqc "
select transition_reservation_status(
  '$WEB2'::uuid, '$HOTEL'::uuid, 'confirmed', 'direct_confirmed',
  null, 'system', '{\"source\":\"website_approve\"}'::jsonb, null, null, null, null, 'inquiry', '$ROOM2'::uuid
);
")
echo "$WEB2_JSON" | grep -q '"success": true'
ROOM_ASSIGNED=$(psqlq -tAqc "select room_id::text from reservations where id = '$WEB2'::uuid;" | clean)
test "$ROOM_ASSIGNED" = "$ROOM2"
echo "PASS website inquiry→confirmed allocates p_room_id (migrated)"

WRONG_HOTEL=$(psqlq -tAqc "insert into hotels default values returning id;" | clean)
WRONG_ROOM=$(psqlq -tAqc "insert into rooms (hotel_id) values ('$WRONG_HOTEL'::uuid) returning id;" | clean)
WEB3=$(psqlq -tAqc "insert into reservations (hotel_id, room_id, status) values ('$HOTEL'::uuid, null, 'inquiry') returning id;" | clean)
GUARD=$(psqlq -tAqc "
select transition_reservation_status(
  '$WEB3'::uuid, '$HOTEL'::uuid, 'confirmed', 'direct_confirmed',
  null, 'system', '{}'::jsonb, null, null, null, null, 'inquiry', '$WRONG_ROOM'::uuid
)->>'code';
" | clean)
test "$GUARD" = "INVALID_ROOM"
echo "PASS cross-hotel p_room_id rejected (code=$GUARD)"

echo "ALL CP-A05.33 disposable RPC checks passed on $DB"
