import { describe, expect, it } from 'vitest'
import {
  listingMapNeedsCategory,
  planWebsiteListingUpsert,
} from '@/lib/website/listing-map-upsert'

const hotel = '11111111-1111-4111-8111-111111111111'
const otherHotel = '22222222-2222-4222-8222-222222222222'
const deluxe = '33333333-3333-4333-8333-333333333333'
const suite = '44444444-4444-4444-8444-444444444444'
const listingA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const listingB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const room1 = '55555555-5555-4555-8555-555555555555'

const categories = [
  { id: deluxe, hotelId: hotel, name: 'Deluxe' },
  { id: suite, hotelId: otherHotel, name: 'Suite' },
]
const rooms = [{ id: room1, hotelId: hotel, categoryId: deluxe, number: '101' }]

describe('planWebsiteListingUpsert', () => {
  it('requires a category on a new listing', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: null,
      roomCategoryId: null,
      rooms,
      categories,
      existingMaps: [],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('NO_CATEGORY')
  })

  it('accepts a hotel category for a single-unit listing', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: null,
      roomCategoryId: deluxe,
      rooms,
      categories,
      existingMaps: [],
    })
    expect(result).toMatchObject({
      ok: true,
      roomCategoryId: deluxe,
      preservedHotelOnly: false,
    })
  })

  it('rejects a category from another hotel', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: null,
      roomCategoryId: suite,
      rooms,
      categories,
      existingMaps: [],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })

  it('derives and verifies the room category', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: room1,
      roomCategoryId: null,
      rooms,
      categories,
      existingMaps: [],
    })
    expect(result).toMatchObject({ ok: true, roomId: room1, roomCategoryId: deluxe })
  })

  it('rejects a room/category mismatch', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: room1,
      roomCategoryId: suite,
      rooms,
      categories,
      existingMaps: [],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })

  it('preserves an existing hotel-only map until an owner picks a category', () => {
    const existing = {
      id: 'map-1',
      websitePropertyId: listingA,
      hotelId: hotel,
      roomId: null,
      roomCategoryId: null,
      isActive: true,
    }
    expect(listingMapNeedsCategory(existing)).toBe(true)
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingA,
      roomId: null,
      roomCategoryId: null,
      rooms,
      categories,
      existingMaps: [existing],
    })
    expect(result).toMatchObject({
      ok: true,
      roomCategoryId: null,
      preservedHotelOnly: true,
    })
  })

  it('enforces one website listing per PMS category', () => {
    const result = planWebsiteListingUpsert({
      hotelId: hotel,
      websitePropertyId: listingB,
      roomId: null,
      roomCategoryId: deluxe,
      rooms,
      categories,
      existingMaps: [
        {
          id: 'map-1',
          websitePropertyId: listingA,
          hotelId: hotel,
          roomId: null,
          roomCategoryId: deluxe,
          isActive: true,
        },
      ],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('DUPLICATE_CATEGORY')
  })
})
