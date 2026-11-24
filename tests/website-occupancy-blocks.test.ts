import { describe, expect, it } from 'vitest'
import {
  blocksForMappedRoom,
  blocksWhenHotelFullyBooked,
  coalesceNightsToRanges,
  listingOccupancyBlocks,
  mergeOverlappingBlocks,
  type ListingRoom,
} from '@/lib/website/occupancy-blocks'

describe('coalesceNightsToRanges', () => {
  it('merges consecutive nights into exclusive ranges', () => {
    expect(coalesceNightsToRanges(['2026-09-01', '2026-09-02', '2026-09-04'])).toEqual([
      { startDate: '2026-09-01', endDate: '2026-09-03' },
      { startDate: '2026-09-04', endDate: '2026-09-05' },
    ])
  })

  it('returns empty for no nights', () => {
    expect(coalesceNightsToRanges([])).toEqual([])
  })
})

describe('blocksForMappedRoom', () => {
  it('exports only spans for the mapped room', () => {
    const blocks = blocksForMappedRoom(
      [
        { roomId: 'r1', checkIn: '2026-09-01', checkOut: '2026-09-04' },
        { roomId: 'r2', checkIn: '2026-09-02', checkOut: '2026-09-05' },
      ],
      'r1',
    )
    expect(blocks).toEqual([
      {
        startDate: '2026-09-01',
        endDate: '2026-09-04',
        reservationId: null,
        notes: 'PMS occupancy',
      },
    ])
  })
})

describe('blocksWhenHotelFullyBooked', () => {
  it('blocks a night only when every room is taken', () => {
    const blocks = blocksWhenHotelFullyBooked(
      [
        { roomId: 'r1', checkIn: '2026-09-01', checkOut: '2026-09-03' },
        { roomId: 'r2', checkIn: '2026-09-02', checkOut: '2026-09-04' },
      ],
      ['r1', 'r2'],
    )
    // Only 2026-09-02 is fully booked (both rooms).
    expect(blocks).toEqual([
      {
        startDate: '2026-09-02',
        endDate: '2026-09-03',
        reservationId: null,
        notes: 'PMS hotel fully occupied',
      },
    ])
  })

  it('returns nothing when a room stays free', () => {
    const blocks = blocksWhenHotelFullyBooked(
      [{ roomId: 'r1', checkIn: '2026-09-01', checkOut: '2026-09-05' }],
      ['r1', 'r2'],
    )
    expect(blocks).toEqual([])
  })
})

const hotel = 'hotel-1'
const deluxe = 'cat-deluxe'
const standard = 'cat-standard'

function room(id: string, categoryId: string, sellable = true): ListingRoom {
  return { id, hotelId: hotel, categoryId, sellable }
}

describe('listingOccupancyBlocks', () => {
  const rooms = [room('dlx-1', deluxe), room('dlx-2', deluxe), room('std-1', standard)]

  it('does not let a deluxe reservation block a standard listing', () => {
    const standardListing = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: standard,
      categoryHotelId: hotel,
      spans: [{ roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' }],
      rooms,
    })
    expect(standardListing).toMatchObject({ ok: true, mode: 'category', blocks: [] })
  })

  it('keeps a category open while one eligible room remains', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: hotel,
      spans: [{ roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' }],
      rooms,
    })
    expect(result).toMatchObject({ ok: true, blocks: [] })
  })

  it('blocks a category only on nights when every sellable room is occupied', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: hotel,
      spans: [
        { roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' },
        { roomId: 'dlx-2', checkIn: '2026-09-01', checkOut: '2026-09-03' },
      ],
      rooms,
    })
    expect(result).toEqual({
      ok: true,
      mode: 'category',
      blocks: [
        {
          startDate: '2026-09-01',
          endDate: '2026-09-03',
          reservationId: null,
          notes: 'PMS category fully occupied',
        },
      ],
    })
  })

  it('keeps a mapped room on that room alone', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: 'std-1',
      roomCategoryId: null,
      categoryHotelId: null,
      spans: [
        { roomId: 'std-1', checkIn: '2026-09-01', checkOut: '2026-09-02' },
        { roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-08' },
      ],
      rooms,
    })
    expect(result).toMatchObject({
      ok: true,
      mode: 'room',
      blocks: [expect.objectContaining({ startDate: '2026-09-01', endDate: '2026-09-02' })],
    })
  })

  it('fails a category from another hotel without returning blocks', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: 'hotel-2',
      spans: [{ roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' }],
      rooms,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_MISMATCH')
  })

  it('keeps a null category on the whole-hotel rule', () => {
    const open = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: null,
      categoryHotelId: null,
      spans: [{ roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' }],
      rooms,
    })
    expect(open).toMatchObject({ ok: true, mode: 'legacy_hotel', blocks: [] })

    const full = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: null,
      categoryHotelId: null,
      spans: [
        { roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-03' },
        { roomId: 'dlx-2', checkIn: '2026-09-01', checkOut: '2026-09-03' },
        { roomId: 'std-1', checkIn: '2026-09-01', checkOut: '2026-09-03' },
      ],
      rooms,
    })
    expect(full).toMatchObject({
      ok: true,
      mode: 'legacy_hotel',
      blocks: [expect.objectContaining({ startDate: '2026-09-01', endDate: '2026-09-03' })],
    })
  })

  it('is deterministic across duplicate calculations', () => {
    const input = {
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: hotel,
      spans: [
        { roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-04' },
        { roomId: 'dlx-2', checkIn: '2026-09-01', checkOut: '2026-09-04' },
      ],
      rooms,
    }
    expect(listingOccupancyBlocks(input)).toEqual(listingOccupancyBlocks(input))
  })

  it('keeps a reservation id only on a room-specific block', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: 'std-1',
      roomCategoryId: null,
      categoryHotelId: null,
      spans: [
        {
          roomId: 'std-1',
          checkIn: '2026-09-01',
          checkOut: '2026-09-03',
          reservationId: 'res-std',
        },
        {
          roomId: 'dlx-1',
          checkIn: '2026-09-01',
          checkOut: '2026-09-03',
          reservationId: 'res-dlx',
        },
      ],
      rooms,
    })
    expect(result).toMatchObject({
      ok: true,
      mode: 'room',
      blocks: [expect.objectContaining({ reservationId: 'res-std' })],
    })
  })

  it('does not assign either reservation id to a category aggregate', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: hotel,
      spans: [
        {
          roomId: 'dlx-1',
          checkIn: '2026-09-01',
          checkOut: '2026-09-04',
          reservationId: 'res-a',
        },
        {
          roomId: 'dlx-2',
          checkIn: '2026-09-01',
          checkOut: '2026-09-04',
          reservationId: 'res-b',
        },
      ],
      rooms,
    })
    expect(result).toMatchObject({
      ok: true,
      mode: 'category',
      blocks: [expect.objectContaining({ reservationId: null, startDate: '2026-09-01', endDate: '2026-09-04' })],
    })
    if (result.ok) {
      expect(result.blocks.some((block) => block.reservationId === 'res-a' || block.reservationId === 'res-b')).toBe(
        false,
      )
    }
  })

  it('leaves a legacy hotel aggregate unidentified', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: null,
      categoryHotelId: null,
      spans: [
        { roomId: 'dlx-1', checkIn: '2026-09-01', checkOut: '2026-09-03', reservationId: 'res-a' },
        { roomId: 'dlx-2', checkIn: '2026-09-01', checkOut: '2026-09-03', reservationId: 'res-b' },
        { roomId: 'std-1', checkIn: '2026-09-01', checkOut: '2026-09-03', reservationId: 'res-c' },
      ],
      rooms,
    })
    expect(result).toMatchObject({
      ok: true,
      mode: 'legacy_hotel',
      blocks: [expect.objectContaining({ reservationId: null })],
    })
  })

  it('does not publish an empty clear when the category has no sellable room', () => {
    const result = listingOccupancyBlocks({
      hotelId: hotel,
      roomId: null,
      roomCategoryId: deluxe,
      categoryHotelId: hotel,
      spans: [],
      rooms: [room('dlx-1', deluxe, false)],
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('CATEGORY_UNSELLABLE')
  })
})

describe('no-show hold refresh', () => {
  it('removes only the released no-show span and leaves other rooms untouched', () => {
    const input = {
      hotelId: 'h1',
      roomId: 'r1',
      roomCategoryId: null,
      categoryHotelId: null,
      rooms: [],
    }
    const held = listingOccupancyBlocks({
      ...input,
      spans: [
        { roomId: 'r1', checkIn: '2026-10-21', checkOut: '2026-10-22', reservationId: 'no-show' },
        { roomId: 'r2', checkIn: '2026-10-21', checkOut: '2026-10-24', reservationId: 'other' },
      ],
    })
    expect(held.ok).toBe(true)
    if (held.ok) expect(held.blocks.map((block) => block.reservationId)).toEqual(['no-show'])

    const released = listingOccupancyBlocks({
      ...input,
      spans: [{ roomId: 'r2', checkIn: '2026-10-21', checkOut: '2026-10-24', reservationId: 'other' }],
    })
    expect(released.ok).toBe(true)
    if (released.ok) expect(released.blocks).toEqual([])
  })
})

describe('mergeOverlappingBlocks', () => {
  it('extends overlapping ranges with the same reservation id', () => {
    expect(
      mergeOverlappingBlocks([
        { startDate: '2026-09-01', endDate: '2026-09-03', reservationId: 'a' },
        { startDate: '2026-09-02', endDate: '2026-09-05', reservationId: 'a' },
      ]),
    ).toEqual([{ startDate: '2026-09-01', endDate: '2026-09-05', reservationId: 'a' }])
  })
})
