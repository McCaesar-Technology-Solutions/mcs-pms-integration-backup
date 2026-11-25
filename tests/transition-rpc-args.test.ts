import { describe, expect, it } from 'vitest'
import { buildTransitionReservationRpcArgs } from '@/lib/reservations/transition-rpc-args'

const base = {
  reservationId: 'res-1',
  hotelId: 'hotel-1',
  toStatus: 'confirmed' as const,
  eventType: 'direct_confirmed',
  expectedFrom: 'inquiry' as const,
}

describe('buildTransitionReservationRpcArgs', () => {
  it('omits p_room_id for staff-shaped transitions (baseline RPC compatible)', () => {
    const args = buildTransitionReservationRpcArgs({
      ...base,
      actorId: 'staff-1',
      actorRole: 'receptionist',
      expectedFrom: 'provisional',
      toStatus: 'confirmed',
      eventType: 'hold_converted',
    })
    expect(args).not.toHaveProperty('p_room_id')
    expect(Object.keys(args).sort()).toEqual(
      [
        'p_actor_id',
        'p_actor_role',
        'p_event_type',
        'p_expected_from',
        'p_hold_minutes',
        'p_hold_source',
        'p_hotel_id',
        'p_payload',
        'p_reservation_id',
        'p_room_status',
        'p_room_updated_by',
        'p_to_status',
      ].sort(),
    )
  })

  it('omits p_room_id when roomId is null or empty', () => {
    expect(
      buildTransitionReservationRpcArgs({ ...base, roomId: null }),
    ).not.toHaveProperty('p_room_id')
    expect(
      buildTransitionReservationRpcArgs({ ...base, roomId: '' }),
    ).not.toHaveProperty('p_room_id')
    expect(
      buildTransitionReservationRpcArgs({ ...base, roomId: undefined }),
    ).not.toHaveProperty('p_room_id')
  })

  it('includes p_room_id only for website allocation with a concrete room', () => {
    const args = buildTransitionReservationRpcArgs({
      ...base,
      roomId: 'room-9',
      payload: { source: 'website_approve' },
      actorRole: 'system',
    })
    expect(args.p_room_id).toBe('room-9')
    expect(args.p_payload).toEqual({ source: 'website_approve' })
  })
})
