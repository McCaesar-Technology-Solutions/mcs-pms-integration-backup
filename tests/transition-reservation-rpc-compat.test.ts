import { beforeEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()
const maybeSingle = vi.fn()

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle,
          }),
        }),
      }),
    }),
    rpc,
  }),
}))

vi.mock('@/lib/audit/log', () => ({ writeAuditLog: vi.fn() }))
vi.mock('@/lib/website/push-occupancy', () => ({
  scheduleWebsiteOccupancyPush: vi.fn(),
}))

describe('transitionReservation RPC arg compatibility', () => {
  beforeEach(() => {
    vi.resetModules()
    rpc.mockReset()
    maybeSingle.mockReset()
    rpc.mockResolvedValue({
      data: { success: true, event_id: 'evt-1', from_status: 'provisional' },
      error: null,
    })
  })

  it('staff confirm omits p_room_id (baseline-safe)', async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: 'res-1',
        hotel_id: 'hotel-1',
        room_id: 'room-1',
        guest_id: null,
        guest_name: 'Ama',
        status: 'provisional',
        check_in: '2026-12-01',
        check_out: '2026-12-03',
        channel: 'direct',
        amount_paid: 0,
        total_amount: 100,
        nightly_rate: 50,
        weekly_rate: null,
        monthly_rate: null,
        rate_type: 'nightly',
        folio_locked: false,
      },
    })
    const { transitionReservation } = await import('@/lib/reservations/state-machine')
    const result = await transitionReservation({
      reservationId: 'res-1',
      hotelId: 'hotel-1',
      toStatus: 'confirmed',
      actorId: 'staff-1',
      actorRole: 'receptionist',
    })
    expect(result.success).toBe(true)
    expect(rpc).toHaveBeenCalledTimes(1)
    const [, args] = rpc.mock.calls[0]
    expect(args).not.toHaveProperty('p_room_id')
    expect(args.p_reservation_id).toBe('res-1')
    expect(args.p_expected_from).toBe('provisional')
  })

  it('website confirm includes p_room_id for inquiry allocation', async () => {
    maybeSingle.mockResolvedValue({
      data: {
        id: 'res-2',
        hotel_id: 'hotel-1',
        room_id: null,
        guest_id: null,
        guest_name: 'Kofi',
        status: 'inquiry',
        check_in: '2026-12-01',
        check_out: '2026-12-03',
        channel: 'website',
        amount_paid: 0,
        total_amount: 100,
        nightly_rate: 50,
        weekly_rate: null,
        monthly_rate: null,
        rate_type: 'nightly',
        folio_locked: false,
      },
    })
    const { transitionReservation } = await import('@/lib/reservations/state-machine')
    const result = await transitionReservation({
      reservationId: 'res-2',
      hotelId: 'hotel-1',
      toStatus: 'confirmed',
      actorRole: 'system',
      bypassRoleCheck: true,
      eventType: 'direct_confirmed',
      roomId: 'room-9',
    })
    expect(result.success).toBe(true)
    const [, args] = rpc.mock.calls[0]
    expect(args.p_room_id).toBe('room-9')
  })
})
