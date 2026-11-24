import { beforeEach, describe, expect, it, vi } from 'vitest'
import { hotelTodayISO } from '@/lib/hotel-time'
import { noShowHoldBlocksOccupancy } from '@/lib/reservations/lifecycle'
import {
  parseWebsiteEnquiryIngest,
  reservationExplainsListing,
  reservationInventoryClear,
  selectMappedRoom,
  websiteDateChangePlan,
  websiteReservationCancelKind,
} from '@/lib/website/ingest-enquiry'
import {
  assertWebsiteEnquiryQuantity,
  nextRoomAfterConflict,
  roomsAfterConflict,
  selectMappedRooms,
} from '@/lib/website/allocate-website-enquiry'
import { authorizeWebsiteSync } from '@/lib/website/authorize'

vi.mock('@/lib/env', () => ({
  getWebsiteSyncSecret: () => 'website-sync-secret-16',
}))

const ENQUIRY_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROPERTY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('parseWebsiteEnquiryIngest', () => {
  it('accepts a valid website enquiry', () => {
    const parsed = parseWebsiteEnquiryIngest({
      enquiryId: ENQUIRY_ID,
      propertyId: PROPERTY_ID,
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      guests: 2,
      fullName: 'Ama Mensah',
      email: 'ama@example.com',
      phone: '0244123456',
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects invalid dates and missing name', () => {
    expect(
      parseWebsiteEnquiryIngest({
        enquiryId: ENQUIRY_ID,
        propertyId: PROPERTY_ID,
        checkIn: '01-09-2026',
        checkOut: '2026-09-04',
        guests: 2,
        fullName: 'Ama Mensah',
        email: 'ama@example.com',
        phone: '0244123456',
      }).success,
    ).toBe(false)
  })
})

describe('authorizeWebsiteSync', () => {
  it('accepts a matching bearer token', () => {
    const request = new Request('http://localhost/api/website/enquiries', {
      headers: { authorization: 'Bearer website-sync-secret-16' },
    })
    expect(authorizeWebsiteSync(request)).toBe(true)
  })

  it('rejects a wrong token', () => {
    const request = new Request('http://localhost/api/website/enquiries', {
      headers: { authorization: 'Bearer other-secret-16xxxx' },
    })
    expect(authorizeWebsiteSync(request)).toBe(false)
  })

  it('rejects a request with no bearer token', () => {
    const request = new Request('http://localhost/api/website/enquiries/confirm')
    expect(authorizeWebsiteSync(request)).toBe(false)
  })
})

describe('ingestWebsiteEnquiry', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('returns UNMAPPED when the listing is not linked', async () => {
    vi.doMock('@/lib/reservations/state-machine', () => ({
      transitionReservation: vi.fn(),
    }))
    vi.doMock('@/lib/pricing/room-rates', () => ({
      getRoomRates: vi.fn(),
    }))
    vi.doMock('@/lib/data/occupancy', () => ({
      findAvailableRooms: vi.fn(),
      roomHasClash: vi.fn(),
    }))
    vi.doMock('@/lib/audit/log', () => ({ writeAuditLog: vi.fn() }))
    vi.doMock('@/lib/notifications/notify-task', () => ({ runNotifyTask: vi.fn() }))

    const { ingestWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')

    const admin = {
      from: (table: string) => {
        if (table === 'reservations') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null }) }),
            }),
          }
        }
        if (table === 'website_listing_maps') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null }) }),
            }),
          }
        }
        throw new Error(table)
      },
    }

    const result = await ingestWebsiteEnquiry(admin as never, {
      enquiryId: ENQUIRY_ID,
      propertyId: PROPERTY_ID,
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      guests: 2,
      fullName: 'Ama Mensah',
      email: 'ama@example.com',
      phone: '0244123456',
    })

    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('UNMAPPED')
  })

  it('reuses an existing reservation for the same enquiry', async () => {
    const { ingestWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')
    const admin = {
      from: (table: string) => {
        if (table === 'reservations') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: 'res-1',
                    hotel_id: 'hotel-1',
                    room_id: 'room-1',
                    status: 'provisional',
                  },
                }),
              }),
            }),
          }
        }
        throw new Error(table)
      },
    }

    const result = await ingestWebsiteEnquiry(admin as never, {
      enquiryId: ENQUIRY_ID,
      propertyId: PROPERTY_ID,
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      guests: 2,
      fullName: 'Ama Mensah',
      email: 'ama@example.com',
      phone: '0244123456',
    })

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.reused).toBe(true)
      expect(result.reservationId).toBe('res-1')
    }
  })

  it('records an unallocated inquiry and does not hold inventory', async () => {
    const transitionReservation = vi.fn()
    vi.doMock('@/lib/reservations/state-machine', () => ({ transitionReservation }))
    vi.doMock('@/lib/pricing/room-rates', () => ({
      getCategoryRates: async () => ({
        nightlyRate: 120,
        weeklyRate: 0,
        monthlyRate: 0,
        annualRate: 0,
      }),
      getRoomRates: vi.fn(),
    }))
    vi.doMock('@/lib/data/occupancy', () => ({
      findAvailableRooms: vi.fn(),
      roomHasClash: vi.fn(),
    }))
    vi.doMock('@/lib/audit/log', () => ({ writeAuditLog: vi.fn() }))
    vi.doMock('@/lib/notifications/notify-task', () => ({ runNotifyTask: vi.fn() }))

    const { ingestWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')
    const inserts: Array<Record<string, unknown>> = []

    const admin = {
      from: (table: string) => {
        if (table === 'reservations') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null }) }),
            }),
            insert: (row: Record<string, unknown>) => {
              inserts.push(row)
              return {
                select: () => ({
                  single: async () => ({ data: { id: 'res-new' }, error: null }),
                }),
              }
            },
          }
        }
        if (table === 'website_listing_maps') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    hotel_id: 'hotel-1',
                    room_id: null,
                    room_category_id: 'cat-deluxe',
                    is_active: true,
                  },
                }),
              }),
            }),
          }
        }
        if (table === 'room_categories') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'cat-deluxe', hotel_id: 'hotel-1' },
                }),
              }),
            }),
          }
        }
        if (table === 'guests') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({ maybeSingle: async () => ({ data: { id: 'guest-1' } }) }),
              }),
            }),
            update: () => ({ eq: async () => ({ error: null }) }),
          }
        }
        throw new Error(table)
      },
    }

    const result = await ingestWebsiteEnquiry(admin as never, {
      enquiryId: ENQUIRY_ID,
      propertyId: PROPERTY_ID,
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      guests: 2,
      fullName: 'Ama Mensah',
      email: 'ama@example.com',
      phone: '0244123456',
    })

    expect(transitionReservation).not.toHaveBeenCalled()
    expect(inserts[0]?.room_id).toBeNull()
    expect(inserts[0]?.status).toBe('inquiry')
    expect(inserts[0]?.website_enquiry_id).toBe(ENQUIRY_ID)
    expect(result).toMatchObject({
      ok: true,
      reused: false,
      status: 'inquiry',
      roomId: '',
      reservationId: 'res-new',
    })
  })

  it('rejects quantity greater than one', async () => {
    const { ingestWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')
    const result = await ingestWebsiteEnquiry({} as never, {
      enquiryId: ENQUIRY_ID,
      propertyId: PROPERTY_ID,
      checkIn: '2026-09-01',
      checkOut: '2026-09-04',
      guests: 2,
      quantity: 2,
      fullName: 'Ama Mensah',
      email: 'ama@example.com',
      phone: '0244123456',
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('QUANTITY_UNSUPPORTED')
  })
})

describe('selectMappedRoom', () => {
  const hotel = 'hotel-1'
  const deluxe = 'cat-deluxe'
  const standard = 'cat-standard'

  it('selects the first eligible room in the mapped category', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: null,
      categoryHotelId: hotel,
      rooms: [
        { id: 'std-1', hotelId: hotel, categoryId: standard, eligible: true },
        { id: 'dlx-1', hotelId: hotel, categoryId: deluxe, eligible: true },
      ],
    })
    expect(result).toEqual({ ok: true, roomId: 'dlx-1' })
  })

  it('does not select a room from another category', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: null,
      categoryHotelId: hotel,
      rooms: [{ id: 'std-1', hotelId: hotel, categoryId: standard, eligible: true }],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('ROOM_UNAVAILABLE')
  })

  it('returns a recoverable error when the category has no eligible room', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: null,
      categoryHotelId: hotel,
      rooms: [{ id: 'dlx-1', hotelId: hotel, categoryId: deluxe, eligible: false }],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.code).toBe('ROOM_UNAVAILABLE')
      expect(result.error).toMatch(/mapped category/)
    }
  })

  it('rejects a category that belongs to another hotel', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: null,
      categoryHotelId: 'hotel-2',
      rooms: [{ id: 'dlx-1', hotelId: hotel, categoryId: deluxe, eligible: true }],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })

  it('keeps a null category on the mapped room or the first eligible hotel room', () => {
    expect(
      selectMappedRoom({
        hotelId: hotel,
        roomCategoryId: null,
        mappedRoomId: 'room-9',
        categoryHotelId: null,
        rooms: [
          { id: 'room-1', hotelId: hotel, categoryId: standard, eligible: true },
          { id: 'room-9', hotelId: hotel, categoryId: deluxe, eligible: true },
        ],
      }),
    ).toEqual({ ok: true, roomId: 'room-9' })

    expect(
      selectMappedRoom({
        hotelId: hotel,
        roomCategoryId: null,
        mappedRoomId: null,
        categoryHotelId: null,
        rooms: [
          { id: 'room-1', hotelId: hotel, categoryId: standard, eligible: true },
          { id: 'room-2', hotelId: hotel, categoryId: deluxe, eligible: true },
        ],
      }),
    ).toEqual({ ok: true, roomId: 'room-1' })
  })

  it('does not replace an occupied or unsellable mapped room with another category', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: 'dlx-busy',
      categoryHotelId: hotel,
      rooms: [
        { id: 'dlx-busy', hotelId: hotel, categoryId: deluxe, eligible: false },
        { id: 'std-free', hotelId: hotel, categoryId: standard, eligible: true },
      ],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('ROOM_UNAVAILABLE')
  })

  it('rejects a mapped room that is outside the category', () => {
    const result = selectMappedRoom({
      hotelId: hotel,
      roomCategoryId: deluxe,
      mappedRoomId: 'std-1',
      categoryHotelId: hotel,
      rooms: [{ id: 'std-1', hotelId: hotel, categoryId: standard, eligible: true }],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })
})

describe('approval-time allocation', () => {
  it('keeps quantity 1 and prepares a quantity-aware picker', () => {
    expect(assertWebsiteEnquiryQuantity(undefined)).toEqual({ ok: true, quantity: 1 })
    expect(assertWebsiteEnquiryQuantity(2).ok).toBe(false)
    const rooms = [
      { id: 'dlx-1', hotelId: 'hotel-1', categoryId: 'deluxe', eligible: true },
      { id: 'dlx-2', hotelId: 'hotel-1', categoryId: 'deluxe', eligible: true },
    ]
    expect(
      selectMappedRooms({
        hotelId: 'hotel-1',
        roomCategoryId: 'deluxe',
        mappedRoomId: null,
        categoryHotelId: 'hotel-1',
        rooms,
        quantity: 1,
      }),
    ).toEqual({ ok: true, roomIds: ['dlx-1'] })
  })

  it('retries a different eligible room after a GiST conflict', () => {
    const rooms = [
      { id: 'dlx-1', hotelId: 'hotel-1', categoryId: 'deluxe', eligible: true },
      { id: 'dlx-2', hotelId: 'hotel-1', categoryId: 'deluxe', eligible: true },
    ]
    expect(roomsAfterConflict(rooms, 'dlx-1')[0]?.eligible).toBe(false)
    expect(
      nextRoomAfterConflict(rooms, 'dlx-1', {
        hotelId: 'hotel-1',
        roomCategoryId: 'deluxe',
        mappedRoomId: null,
        categoryHotelId: 'hotel-1',
      }),
    ).toEqual({ ok: true, roomId: 'dlx-2' })
  })

  it('rejects approval when the category is fully occupied', () => {
    const result = selectMappedRoom({
      hotelId: 'hotel-1',
      roomCategoryId: 'deluxe',
      mappedRoomId: null,
      categoryHotelId: 'hotel-1',
      rooms: [
        { id: 'dlx-1', hotelId: 'hotel-1', categoryId: 'deluxe', eligible: false },
        { id: 'std-1', hotelId: 'hotel-1', categoryId: 'standard', eligible: true },
      ],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('ROOM_UNAVAILABLE')
  })
})

describe('confirmWebsiteEnquiry', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('returns the same confirmed reservation on retry', async () => {
    const transitionReservation = vi.fn()
    vi.doMock('@/lib/reservations/state-machine', () => ({ transitionReservation }))
    const { confirmWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')
    const result = await confirmWebsiteEnquiry(
      {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'res-1',
                  hotel_id: 'hotel-1',
                  room_id: 'dlx-1',
                  status: 'confirmed',
                  check_in: '2026-09-01',
                  check_out: '2026-09-04',
                  website_property_id: PROPERTY_ID,
                },
              }),
            }),
          }),
        }),
      } as never,
      ENQUIRY_ID,
    )
    expect(result).toMatchObject({
      ok: true,
      reused: true,
      status: 'confirmed',
      reservationId: 'res-1',
      roomId: 'dlx-1',
    })
    expect(transitionReservation).not.toHaveBeenCalled()
  })

  it('allocates one eligible room and confirms an inquiry', async () => {
    const transitionReservation = vi.fn().mockResolvedValue({ success: true })
    vi.doMock('@/lib/reservations/state-machine', () => ({ transitionReservation }))
    vi.doMock('@/lib/data/occupancy', () => ({
      findAvailableRooms: async () => [{ id: 'dlx-1', number: '12' }],
      roomHasClash: async () => false,
    }))
    vi.doMock('@/lib/audit/log', () => ({ writeAuditLog: vi.fn() }))
    const { confirmWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')

    const reservation = {
      id: 'res-1',
      hotel_id: 'hotel-1',
      room_id: null,
      status: 'inquiry',
      check_in: '2026-09-01',
      check_out: '2026-09-04',
      website_property_id: PROPERTY_ID,
    }

    const admin = {
      from: (table: string) => {
        if (table === 'reservations') {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: reservation }) }),
            }),
            update: (patch: { room_id?: string }) => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({
                        data: { id: 'res-1', room_id: patch.room_id, status: 'inquiry' },
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }
        }
        if (table === 'website_listing_maps') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    hotel_id: 'hotel-1',
                    room_id: null,
                    room_category_id: 'deluxe',
                    is_active: true,
                  },
                }),
                eq: () => ({
                  data: [
                    {
                      hotel_id: 'hotel-1',
                      room_id: null,
                      room_category_id: 'deluxe',
                      is_active: true,
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }
        }
        if (table === 'room_categories') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: 'deluxe', hotel_id: 'hotel-1' } }),
              }),
            }),
          }
        }
        if (table === 'rooms') {
          return {
            select: () => ({
              eq: async () => ({
                data: [
                  {
                    id: 'dlx-1',
                    hotel_id: 'hotel-1',
                    category_id: 'deluxe',
                    status: 'available',
                  },
                ],
                error: null,
              }),
            }),
          }
        }
        throw new Error(table)
      },
    }

    const result = await confirmWebsiteEnquiry(admin as never, ENQUIRY_ID)
    expect(result).toMatchObject({
      ok: true,
      reused: false,
      status: 'confirmed',
      roomId: 'dlx-1',
      reservationId: 'res-1',
    })
    expect(transitionReservation).toHaveBeenCalledWith(
      expect.objectContaining({
        reservationId: 'res-1',
        toStatus: 'confirmed',
        bypassRoleCheck: true,
        roomId: 'dlx-1',
      }),
    )
  })
})

describe('declineWebsiteEnquiry', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('cancels an unallocated inquiry without assigning a room', async () => {
    const transitionReservation = vi.fn().mockResolvedValue({ success: true })
    vi.doMock('@/lib/reservations/state-machine', () => ({ transitionReservation }))
    vi.doMock('@/lib/audit/log', () => ({ writeAuditLog: vi.fn() }))
    const { declineWebsiteEnquiry } = await import('@/lib/website/ingest-enquiry')
    const result = await declineWebsiteEnquiry(
      {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: 'res-1',
                  hotel_id: 'hotel-1',
                  room_id: null,
                  status: 'inquiry',
                  room_held_until: null,
                  guest_name: 'Ama Mensah',
                },
              }),
            }),
          }),
        }),
      } as never,
      ENQUIRY_ID,
    )
    expect(result).toMatchObject({
      ok: true,
      inventoryClear: true,
      reservationStatus: 'cancelled',
      roomId: '',
    })
    expect(transitionReservation).toHaveBeenCalledWith(
      expect.objectContaining({ toStatus: 'cancelled', reservationId: 'res-1' }),
    )
  })
})

describe('no-show hold business date', () => {
  const duringLaEvening = new Date('2026-10-22T06:30:00.000Z')
  const hotelToday = hotelTodayISO('America/Los_Angeles', duringLaEvening)

  it('uses the hotel date when UTC is already the next day, and the boundary is inclusive', () => {
    expect(hotelToday).toBe('2026-10-21')
    expect(duringLaEvening.toISOString().slice(0, 10)).toBe('2026-10-22')
    expect(noShowHoldBlocksOccupancy('2026-10-21', hotelToday)).toBe(true)
    expect(noShowHoldBlocksOccupancy('2026-10-20', hotelToday)).toBe(false)
    expect(noShowHoldBlocksOccupancy(null, hotelToday)).toBe(false)
    expect(reservationInventoryClear('no_show', '2026-10-21', hotelToday)).toBe(false)
    expect(reservationInventoryClear('no_show', '2026-10-20', hotelToday)).toBe(true)
    expect(reservationInventoryClear('cancelled', null, hotelToday)).toBe(true)
    expect(reservationInventoryClear('released', null, hotelToday)).toBe(true)
    expect(websiteReservationCancelKind('no_show', hotelToday, hotelToday)).toBe('release_hold')
    expect(websiteReservationCancelKind('confirmed')).toBe('cancel')
    expect(websiteReservationCancelKind('checked_in')).toBe('blocked')
  })
})

describe('websiteDateChangePlan', () => {
  it('keeps the same reservation for a valid change and rejects in-house or reversed dates', () => {
    expect(
      websiteDateChangePlan({
        status: 'confirmed',
        currentCheckIn: '2026-11-01',
        currentCheckOut: '2026-11-04',
        nextCheckIn: '2026-11-02',
        nextCheckOut: '2026-11-06',
      }),
    ).toBe('apply')
    expect(
      websiteDateChangePlan({
        status: 'confirmed',
        currentCheckIn: '2026-11-02',
        currentCheckOut: '2026-11-06',
        nextCheckIn: '2026-11-02',
        nextCheckOut: '2026-11-06',
      }),
    ).toBe('unchanged')
    expect(
      websiteDateChangePlan({
        status: 'checked_in',
        currentCheckIn: '2026-11-01',
        currentCheckOut: '2026-11-04',
        nextCheckIn: '2026-11-02',
        nextCheckOut: '2026-11-06',
      }),
    ).toBe('blocked')
    expect(
      websiteDateChangePlan({
        status: 'confirmed',
        currentCheckIn: '2026-11-01',
        currentCheckOut: '2026-11-04',
        nextCheckIn: '2026-11-06',
        nextCheckOut: '2026-11-02',
      }),
    ).toBe('invalid')
  })
})

describe('websiteReservationCancelKind', () => {
  it('cancels confirmed and provisional stays and repeats safely when already cancelled', () => {
    expect(websiteReservationCancelKind('confirmed')).toBe('cancel')
    expect(websiteReservationCancelKind('pre_arrival')).toBe('cancel')
    expect(websiteReservationCancelKind('provisional')).toBe('cancel')
    expect(websiteReservationCancelKind('inquiry')).toBe('cancel')
    expect(websiteReservationCancelKind('cancelled')).toBe('already_clear')
    expect(websiteReservationCancelKind('released')).toBe('already_clear')
    expect(websiteReservationCancelKind('checked_in')).toBe('blocked')
    expect(websiteReservationCancelKind('no_show', '2026-10-22', '2026-10-21')).toBe('release_hold')
    expect(websiteReservationCancelKind('no_show', '2026-10-21', '2026-10-21')).toBe('release_hold')
    expect(websiteReservationCancelKind('no_show', '2026-10-20', '2026-10-21')).toBe('already_clear')
    expect(websiteReservationCancelKind('no_show', null, '2026-10-21')).toBe('already_clear')
    expect(websiteReservationCancelKind('no_show', '2026-10-22', '2026-10-21')).toBe('release_hold')
  })
})

describe('reservationExplainsListing', () => {
  const base = {
    status: 'confirmed',
    checkIn: '2026-09-01',
    checkOut: '2026-09-04',
    stayCheckIn: '2026-09-01',
    stayCheckOut: '2026-09-04',
    hotelId: 'hotel-1',
    mapHotelId: 'hotel-1',
    roomId: 'dlx-1',
    roomCategoryId: 'deluxe',
    mappedRoomId: null as string | null,
    mappedCategoryId: 'deluxe',
    mapActive: true,
  }

  it('matches a confirmed reservation in the mapped category and dates', () => {
    expect(reservationExplainsListing(base)).toBe(true)
  })

  it('rejects a different category, hotel, date, or unconfirmed status', () => {
    expect(reservationExplainsListing({ ...base, roomCategoryId: 'standard' })).toBe(false)
    expect(reservationExplainsListing({ ...base, hotelId: 'hotel-2' })).toBe(false)
    expect(reservationExplainsListing({ ...base, checkOut: '2026-09-05' })).toBe(false)
    expect(reservationExplainsListing({ ...base, status: 'provisional' })).toBe(false)
  })

  it('matches a mapped room only when it is that room', () => {
    expect(
      reservationExplainsListing({
        ...base,
        mappedRoomId: 'dlx-1',
        mappedCategoryId: null,
      }),
    ).toBe(true)
    expect(
      reservationExplainsListing({
        ...base,
        mappedRoomId: 'std-1',
        mappedCategoryId: null,
      }),
    ).toBe(false)
  })
})

describe('readWebsiteEnquiryState', () => {
  it('returns the stored status without writing', async () => {
    const { readWebsiteEnquiryState } = await import('@/lib/website/ingest-enquiry')
    const writes: string[] = []
    const admin = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({
                    data: {
                      id: 'res-1',
                      hotel_id: 'hotel-1',
                      room_id: 'room-1',
                      status: 'confirmed',
                    },
                    error: null,
                  }),
                }
              },
            }
          },
          update() {
            writes.push('update')
            return this
          },
          insert() {
            writes.push('insert')
            return this
          },
          delete() {
            writes.push('delete')
            return this
          },
        }
      },
    }
    const result = await readWebsiteEnquiryState(admin as never, ENQUIRY_ID)
    expect(result).toMatchObject({ ok: true, found: true, status: 'confirmed', reservationId: 'res-1' })
    expect(writes).toEqual([])
  })

  it('reports a missing reservation without treating that as an error', async () => {
    const { readWebsiteEnquiryState } = await import('@/lib/website/ingest-enquiry')
    const admin = {
      from() {
        return {
          select() {
            return {
              eq() {
                return { maybeSingle: async () => ({ data: null, error: null }) }
              },
            }
          },
        }
      },
    }
    const result = await readWebsiteEnquiryState(admin as never, ENQUIRY_ID)
    expect(result).toEqual({ ok: true, found: false })
  })
})
