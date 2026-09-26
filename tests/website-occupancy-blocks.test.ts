import { describe, expect, it } from 'vitest'
import {
  blocksForMappedRoom,
  blocksWhenHotelFullyBooked,
  coalesceNightsToRanges,
  mergeOverlappingBlocks,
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
