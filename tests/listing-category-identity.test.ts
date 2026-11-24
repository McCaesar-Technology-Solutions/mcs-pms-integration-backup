import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveListingCategoryIdentity } from '@/lib/website/listing-category-identity'

const hotel = '11111111-1111-4111-8111-111111111111'
const otherHotel = '22222222-2222-4222-8222-222222222222'
const deluxe = '33333333-3333-4333-8333-333333333333'
const standard = '44444444-4444-4444-8444-444444444444'
const room1 = '55555555-5555-4555-8555-555555555555'

const categories = [
  { id: deluxe, hotelId: hotel, name: 'Deluxe' },
  { id: standard, hotelId: otherHotel, name: 'Standard' },
]

const rooms = [
  { id: room1, hotelId: hotel, categoryId: deluxe, status: 'available' },
  { id: '66666666-6666-4666-8666-666666666666', hotelId: hotel, categoryId: deluxe, status: 'maintenance' },
]

describe('resolveListingCategoryIdentity', () => {
  it('maps a listing to its hotel category and sellable capacity', () => {
    const result = resolveListingCategoryIdentity({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categories,
      rooms,
    })
    expect(result).toMatchObject({
      ok: true,
      hotelId: hotel,
      categoryId: deluxe,
      sellableUnitCount: 1,
      physicalRoomCount: 2,
      capacityVerified: true,
    })
  })

  it('rejects an unknown category id', () => {
    const result = resolveListingCategoryIdentity({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: '77777777-7777-4777-8777-777777777777',
      categories,
      rooms,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('INVALID_CATEGORY')
  })

  it('rejects a category from another hotel', () => {
    const result = resolveListingCategoryIdentity({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: standard,
      categories,
      rooms,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })

  it('resolves a single-unit room map from the room category', () => {
    const result = resolveListingCategoryIdentity({
      hotelId: hotel,
      roomId: room1,
      roomCategoryId: null,
      categories,
      rooms,
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.categoryId).toBe(deluxe)
      expect(result.sellableUnitCount).toBe(1)
    }
  })

  it('does not invent capacity when the listing has no category', () => {
    const result = resolveListingCategoryIdentity({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: null,
      categories,
      rooms,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('NO_CATEGORY')
  })
})

describe('demo isolation', () => {
  beforeEach(() => {
    vi.resetModules()
    process.env.DEMO_MODE = 'true'
    process.env.NEXT_PUBLIC_DEMO_MODE = 'true'
  })

  afterEach(() => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
  })

  it('blocks listing-map pushes from demo mode', async () => {
    const { pushWebsiteListingMapsForHotel, clearWebsiteListingMap } = await import(
      '@/lib/website/push-listing-maps'
    )
    await expect(pushWebsiteListingMapsForHotel(hotel)).resolves.toMatchObject({
      ok: false,
      code: 'DEMO_BLOCKED',
    })
    await expect(clearWebsiteListingMap(hotel)).resolves.toMatchObject({
      ok: false,
      code: 'DEMO_BLOCKED',
    })
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
  })
})
