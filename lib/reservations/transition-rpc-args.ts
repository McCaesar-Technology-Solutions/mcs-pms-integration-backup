import type { Json } from '@/lib/supabase/types'
import type { ReservationActorRole, ReservationStatus } from '@/types'

/**
 * PostgREST rejects unknown named parameters. Production baseline
 * `transition_reservation_status` (through migration 078) has no `p_room_id`.
 * Website confirmation may allocate a room in the same UPDATE only after
 * migrations `20261112000001` / `0002`. Staff and other transitions must omit
 * the key so a candidate deploy stays compatible with the baseline RPC.
 */
export type TransitionReservationRpcArgs = {
  p_reservation_id: string
  p_hotel_id: string
  p_to_status: ReservationStatus
  p_event_type: string
  p_actor_id: string | null
  p_actor_role: ReservationActorRole | null
  p_payload: Json
  p_room_status: string | null
  p_room_updated_by: string | null
  p_hold_source: string | null
  p_hold_minutes: number | null
  p_expected_from: ReservationStatus
  p_room_id?: string
}

export function buildTransitionReservationRpcArgs(input: {
  reservationId: string
  hotelId: string
  toStatus: ReservationStatus
  eventType: string
  actorId?: string | null
  actorRole?: ReservationActorRole | null
  payload?: Record<string, unknown>
  roomStatus?: string | null
  holdSource?: string | null
  holdMinutes?: number | null
  expectedFrom: ReservationStatus
  /** Only set for website inquiry→confirmed allocation. Never send null. */
  roomId?: string | null
}): TransitionReservationRpcArgs {
  const args: TransitionReservationRpcArgs = {
    p_reservation_id: input.reservationId,
    p_hotel_id: input.hotelId,
    p_to_status: input.toStatus,
    p_event_type: input.eventType,
    p_actor_id: input.actorId ?? null,
    p_actor_role: input.actorRole ?? null,
    p_payload: (input.payload ?? {}) as Json,
    p_room_status: input.roomStatus ?? null,
    p_room_updated_by: input.actorId ?? null,
    p_hold_source: input.holdSource ?? null,
    p_hold_minutes: input.holdMinutes ?? null,
    p_expected_from: input.expectedFrom,
  }

  if (typeof input.roomId === 'string' && input.roomId.length > 0) {
    args.p_room_id = input.roomId
  }

  return args
}
