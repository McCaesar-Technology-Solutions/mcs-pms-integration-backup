import { beforeEach, describe, expect, it, vi } from 'vitest'

const secret = 'website-sync-secret-16'
const enquiryId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const reservationId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const hotelId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const roomId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const h = vi.hoisted(() => ({
  tables: {
    reservations: [] as Record<string, unknown>[],
    rooms: [] as Record<string, unknown>[],
    hotels: [] as Record<string, unknown>[],
  },
  readError: null as string | null,
  clash: false,
  transitionError: null as string | null,
}))

vi.mock('@/lib/env', () => ({
  getWebsiteSyncSecret: () => secret,
  isProd: () => false,
}))

vi.mock('@/lib/demo/command', () => ({
  demoHttpBlocked: () => null,
}))

vi.mock('@/lib/rate-limit', () => ({
  assertRateLimit: async () => null,
  ipRateKey: () => 'website-test',
  requestClientIp: () => '127.0.0.1',
  API_RATE_LIMITS: { websiteDecline: {}, websiteConfirm: {} },
}))

vi.mock('@/lib/audit/log', () => ({
  writeAuditLog: async () => undefined,
}))

vi.mock('@/lib/website/push-occupancy', () => ({
  scheduleWebsiteOccupancyPush: () => undefined,
}))

vi.mock('@/lib/data/occupancy', () => ({
  roomHasClash: async () => h.clash,
  findAvailableRooms: async () => [],
}))

vi.mock('@/lib/reservations/state-machine', () => ({
  transitionReservation: async () => {
    if (h.transitionError) return { success: false, error: h.transitionError, code: 'RPC_ERROR' }
    const row = h.tables.reservations[0]
    if (row) row.status = 'cancelled'
    return { success: true }
  },
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from(table: 'reservations' | 'rooms' | 'hotels') {
      const filters: [string, unknown][] = []
      let patch: Record<string, unknown> | null = null
      const rows = () =>
        (h.tables[table] ?? []).filter((row) => filters.every(([key, value]) => row[key] === value))
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (key: string, value: unknown) => {
          filters.push([key, value])
          return builder
        },
        update: (next: Record<string, unknown>) => {
          patch = next
          return builder
        },
        maybeSingle: async () => {
          if (table === 'reservations' && h.readError) {
            return { data: null, error: { message: h.readError } }
          }
          return { data: rows()[0] ?? null, error: null }
        },
        then: (resolve: (value: { data: null; error: null }) => void) => {
          if (patch) {
            for (const row of rows()) Object.assign(row, patch)
          }
          resolve({ data: null, error: null })
        },
      }
      return builder
    },
  }),
}))

import { POST as cancel } from '@/app/api/website/enquiries/cancel/route'
import { POST as dates } from '@/app/api/website/enquiries/dates/route'
import { POST as decline } from '@/app/api/website/enquiries/decline/route'
import { POST as status } from '@/app/api/website/enquiries/status/route'

function call(handler: (request: Request) => Promise<Response>, body: unknown, authorization?: string) {
  return handler(
    new Request('http://pms.test/api/website/enquiries', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

function stay(status: string, extra: Record<string, unknown> = {}) {
  h.tables.reservations = [
    {
      id: reservationId,
      hotel_id: hotelId,
      room_id: roomId,
      status,
      check_in: '2026-11-01',
      check_out: '2026-11-04',
      guest_name: 'Ama',
      website_enquiry_id: enquiryId,
      room_held_until: null,
      ...extra,
    },
  ]
  h.tables.rooms = [{ id: roomId, hotel_id: hotelId, status: 'available', category_id: null }]
  h.tables.hotels = [{ id: hotelId, timezone: 'Africa/Accra' }]
}

beforeEach(() => {
  h.tables.reservations = []
  h.tables.rooms = []
  h.tables.hotels = []
  h.readError = null
  h.clash = false
  h.transitionError = null
})

describe('website sync HTTP contract', () => {
  it('rejects a missing or wrong bearer token', async () => {
    const missing = await call(cancel, { enquiryId })
    expect(missing.status).toBe(401)
    const wrong = await call(dates, { enquiryId, checkIn: '2026-11-02', checkOut: '2026-11-05' }, 'Bearer nope')
    expect(wrong.status).toBe(401)
  })

  it('rejects invalid JSON and malformed fields', async () => {
    const json = await call(decline, '{', `Bearer ${secret}`)
    expect(json.status).toBe(400)
    const id = await call(status, { enquiryId: 'not-a-uuid' }, `Bearer ${secret}`)
    expect(id.status).toBe(400)
    stay('confirmed')
    const range = await call(
      dates,
      { enquiryId, checkIn: '2026-11-06', checkOut: '2026-11-02' },
      `Bearer ${secret}`,
    )
    expect(range.status).toBe(422)
    const body = await range.json()
    expect(body.code).toBe('INVALID_DATES')
  })

  it('returns the fields the website reads for cancel, dates, decline, and status', async () => {
    stay('confirmed')
    const cancelled = await call(cancel, { enquiryId }, `Bearer ${secret}`)
    expect(cancelled.status).toBe(200)
    expect(await cancelled.json()).toMatchObject({
      ok: true,
      reservationId,
      status: 'cancelled',
      inventoryClear: true,
      reused: false,
    })

    stay('confirmed')
    const moved = await call(
      dates,
      { enquiryId, checkIn: '2026-11-02', checkOut: '2026-11-06' },
      `Bearer ${secret}`,
    )
    expect(moved.status).toBe(200)
    expect(await moved.json()).toMatchObject({
      ok: true,
      reservationId,
      status: 'confirmed',
      checkIn: '2026-11-02',
      checkOut: '2026-11-06',
      reused: false,
    })
    expect(h.tables.reservations[0]?.check_in).toBe('2026-11-02')
    expect(h.tables.reservations[0]?.total_amount).toBeUndefined()

    stay('provisional')
    const declined = await call(decline, { enquiryId }, `Bearer ${secret}`)
    expect(await declined.json()).toMatchObject({
      ok: true,
      status: 'cancelled',
      inventoryClear: true,
      reused: false,
    })

    stay('cancelled')
    const looked = await call(status, { enquiryId }, `Bearer ${secret}`)
    expect(await looked.json()).toMatchObject({
      ok: true,
      found: true,
      reservationId,
      status: 'cancelled',
      checkIn: '2026-11-01',
      checkOut: '2026-11-04',
      inventoryClear: true,
    })
  })

  it('distinguishes a missing reservation from a database failure', async () => {
    const missing = await call(cancel, { enquiryId }, `Bearer ${secret}`)
    expect(missing.status).toBe(404)
    expect((await missing.json()).code).toBe('NOT_FOUND')

    h.readError = 'connect postgres://user:secret-token@db.internal/postgres'
    const failed = await call(status, { enquiryId }, `Bearer ${secret}`)
    expect(failed.status).toBe(422)
    const body = await failed.json()
    expect(body.code).toBe('READ_FAILED')
    expect(body.code).not.toBe('NOT_FOUND')
    expect(JSON.stringify(body)).not.toContain('secret-token')
    expect(body.inventoryClear).toBeUndefined()
  })

  it('refuses in-house cancellation and rescheduling', async () => {
    stay('checked_in')
    const cancelled = await call(cancel, { enquiryId }, `Bearer ${secret}`)
    expect(cancelled.status).toBe(422)
    expect((await cancelled.json()).code).toBe('INVALID_STATUS')
    const moved = await call(
      dates,
      { enquiryId, checkIn: '2026-11-02', checkOut: '2026-11-06' },
      `Bearer ${secret}`,
    )
    expect((await moved.json()).code).toBe('INVALID_STATUS')
    expect(h.tables.reservations[0]?.check_in).toBe('2026-11-01')
  })

  it('releases an active no-show hold and reports inventoryClear only after the re-read', async () => {
    stay('no_show', { room_held_until: '2099-01-01' })
    const released = await call(cancel, { enquiryId }, `Bearer ${secret}`)
    expect(released.status).toBe(200)
    expect(await released.json()).toMatchObject({
      ok: true,
      status: 'no_show',
      inventoryClear: true,
      reused: false,
    })
    expect(h.tables.reservations[0]?.room_held_until).toBeNull()

    stay('no_show', { room_held_until: '2099-01-01' })
    const looked = await call(status, { enquiryId }, `Bearer ${secret}`)
    expect(await looked.json()).toMatchObject({ status: 'no_show', inventoryClear: false })
  })

  it('repeats a decline of an already released stay without another transition', async () => {
    stay('cancelled')
    const again = await call(decline, { enquiryId }, `Bearer ${secret}`)
    expect(await again.json()).toMatchObject({
      ok: true,
      status: 'cancelled',
      inventoryClear: true,
      reused: true,
    })
  })

  it('rejects a date change that overlaps another stay', async () => {
    stay('confirmed')
    h.clash = true
    const moved = await call(
      dates,
      { enquiryId, checkIn: '2026-11-02', checkOut: '2026-11-06' },
      `Bearer ${secret}`,
    )
    expect(moved.status).toBe(422)
    expect((await moved.json()).code).toBe('ROOM_UNAVAILABLE')
    expect(h.tables.reservations[0]?.check_in).toBe('2026-11-01')
  })

  it('hides an internal transition error', async () => {
    stay('confirmed')
    h.transitionError = 'rpc failed postgres://user:secret-token@db'
    const cancelled = await call(cancel, { enquiryId }, `Bearer ${secret}`)
    expect(cancelled.status).toBe(422)
    const body = await cancelled.json()
    expect(body.code).not.toBe('NOT_FOUND')
    expect(JSON.stringify(body)).not.toContain('secret-token')
  })
})
