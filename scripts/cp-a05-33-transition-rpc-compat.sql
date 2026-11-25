-- CP-A05.33 disposable RPC signature compatibility.
-- Minimal tables only — not a full schema clone. No production data.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DROP TABLE IF EXISTS reservation_holds CASCADE;
DROP TABLE IF EXISTS reservation_events CASCADE;
DROP TABLE IF EXISTS reservations CASCADE;
DROP TABLE IF EXISTS rooms CASCADE;
DROP TABLE IF EXISTS hotels CASCADE;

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

-- Baseline signature matching migration 078 (no p_room_id).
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
    RETURN jsonb_build_object('success', false, 'code', 'CONCURRENT_MODIFICATION', 'from_status', v_from);
  END IF;
  UPDATE reservations SET status = p_to_status WHERE id = p_reservation_id;
  INSERT INTO reservation_events (
    reservation_id, hotel_id, event_type, from_status, to_status, actor_id, actor_role, payload
  ) VALUES (
    p_reservation_id, p_hotel_id, p_event_type, v_from, p_to_status, p_actor_id, p_actor_role, p_payload
  ) RETURNING id INTO v_event_id;
  RETURN jsonb_build_object('success', true, 'event_id', v_event_id, 'from_status', v_from, 'to_status', p_to_status);
END;
$$;
