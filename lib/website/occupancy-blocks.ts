/**
 * Pure helpers: turn PMS occupancy spans into website availability ranges.
 * Date semantics match PMS / website: end_date is exclusive (checkout day free).
 */

export interface OccupancySpanLike {
  roomId: string
  checkIn: string
  checkOut: string
  /** Set only when this span is one reservation. Absent for guest stays. */
  reservationId?: string | null
}

export interface WebsiteOccupancyBlock {
  startDate: string
  endDate: string
  reservationId?: string | null
  notes?: string | null
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function eachNight(checkIn: string, checkOut: string): string[] {
  if (checkOut <= checkIn) return []
  const nights: string[] = []
  for (let d = checkIn; d < checkOut; d = addDaysISO(d, 1)) {
    nights.push(d)
  }
  return nights
}

/** Merge sorted unique ISO night dates into exclusive [start, end) ranges. */
export function coalesceNightsToRanges(nights: string[]): { startDate: string; endDate: string }[] {
  const sorted = [...new Set(nights)].sort()
  if (sorted.length === 0) return []

  const ranges: { startDate: string; endDate: string }[] = []
  let start = sorted[0]!
  let prev = sorted[0]!

  for (let i = 1; i < sorted.length; i++) {
    const day = sorted[i]!
    if (day === addDaysISO(prev, 1)) {
      prev = day
      continue
    }
    ranges.push({ startDate: start, endDate: addDaysISO(prev, 1) })
    start = day
    prev = day
  }
  ranges.push({ startDate: start, endDate: addDaysISO(prev, 1) })
  return ranges
}

/**
 * Room-mapped listing: export each overlapping span as a block (preserves reservation ids when provided).
 */
export function blocksForMappedRoom(
  spans: OccupancySpanLike[],
  roomId: string,
  reservationIdsBySpan?: Map<string, string>,
): WebsiteOccupancyBlock[] {
  const blocks: WebsiteOccupancyBlock[] = []
  for (const span of spans) {
    if (span.roomId !== roomId) continue
    if (span.checkOut <= span.checkIn) continue
    const key = `${span.roomId}|${span.checkIn}|${span.checkOut}`
    blocks.push({
      startDate: span.checkIn,
      endDate: span.checkOut,
      reservationId: span.reservationId ?? reservationIdsBySpan?.get(key) ?? null,
      notes: 'PMS occupancy',
    })
  }
  return mergeOverlappingBlocks(blocks)
}

export type ListingRoom = {
  id: string
  hotelId: string
  categoryId: string | null
  /** False for cleaning, inspection, or maintenance. Those rooms are not remaining capacity. */
  sellable: boolean
}

export type ListingOccupancyResult =
  | { ok: true; mode: 'room' | 'category' | 'legacy_hotel'; blocks: WebsiteOccupancyBlock[] }
  | { ok: false; code: 'CATEGORY_MISMATCH' | 'CATEGORY_UNSELLABLE'; error: string }

/**
 * Blocks to push for one website listing.
 *
 * A mapped room uses that room only. Each block keeps that span's reservation id.
 * Category and whole-hotel blocks are aggregates. Their reservation id stays
 * null even when several reservations produced the span. One id would claim
 * a stay the block does not uniquely represent.
 * A category uses sellable rooms in that category and hotel. A night is blocked
 * only when every one of those rooms is occupied. No sellable room does not
 * publish an empty clear.
 * Neither room nor category uses every room id in the hotel, including
 * unsellable rooms. A night is blocked only when all of those rooms are occupied.
 * That legacy rule can leave a listing open while one category is full.
 */
export function listingOccupancyBlocks(input: {
  hotelId: string
  roomId: string | null
  roomCategoryId: string | null
  categoryHotelId: string | null
  spans: OccupancySpanLike[]
  rooms: ListingRoom[]
}): ListingOccupancyResult {
  if (input.roomId) {
    return {
      ok: true,
      mode: 'room',
      blocks: blocksForMappedRoom(input.spans, input.roomId),
    }
  }

  if (input.roomCategoryId) {
    if (!input.categoryHotelId || input.categoryHotelId !== input.hotelId) {
      return {
        ok: false,
        code: 'CATEGORY_MISMATCH',
        error: 'The mapped category does not belong to this hotel.',
      }
    }
    const sellable = input.rooms.filter(
      (room) =>
        room.hotelId === input.hotelId &&
        room.categoryId === input.roomCategoryId &&
        room.sellable,
    )
    if (sellable.length === 0) {
      return {
        ok: false,
        code: 'CATEGORY_UNSELLABLE',
        error: 'The mapped category has no sellable room. Previous occupancy was left in place.',
      }
    }
    const blocks = blocksWhenHotelFullyBooked(
      input.spans,
      sellable.map((room) => room.id),
    ).map((block) => ({ ...block, notes: 'PMS category fully occupied' }))
    return { ok: true, mode: 'category', blocks }
  }

  const hotelRoomIds = input.rooms.filter((room) => room.hotelId === input.hotelId).map((room) => room.id)
  return {
    ok: true,
    mode: 'legacy_hotel',
    blocks: blocksWhenHotelFullyBooked(input.spans, hotelRoomIds),
  }
}

/**
 * Hotel-wide listing (any room): a night is blocked only when every room is occupied.
 */
export function blocksWhenHotelFullyBooked(
  spans: OccupancySpanLike[],
  roomIds: string[],
): WebsiteOccupancyBlock[] {
  if (roomIds.length === 0) return []

  const roomSet = new Set(roomIds)
  const nights = new Set<string>()
  const occupiedByNight = new Map<string, Set<string>>()

  for (const span of spans) {
    if (!roomSet.has(span.roomId)) continue
    for (const night of eachNight(span.checkIn, span.checkOut)) {
      let set = occupiedByNight.get(night)
      if (!set) {
        set = new Set()
        occupiedByNight.set(night, set)
      }
      set.add(span.roomId)
    }
  }

  for (const [night, occupied] of occupiedByNight) {
    if (occupied.size >= roomIds.length) nights.add(night)
  }

  return coalesceNightsToRanges([...nights]).map((r) => ({
    ...r,
    reservationId: null,
    notes: 'PMS hotel fully occupied',
  }))
}

/** Merge overlapping / adjacent exclusive ranges (same reservationId coalesced only if identical). */
export function mergeOverlappingBlocks(blocks: WebsiteOccupancyBlock[]): WebsiteOccupancyBlock[] {
  if (blocks.length === 0) return []
  const sorted = [...blocks].sort((a, b) =>
    a.startDate === b.startDate
      ? a.endDate.localeCompare(b.endDate)
      : a.startDate.localeCompare(b.startDate),
  )

  const out: WebsiteOccupancyBlock[] = []
  for (const block of sorted) {
    const last = out[out.length - 1]
    if (
      last &&
      last.reservationId === block.reservationId &&
      block.startDate <= last.endDate
    ) {
      if (block.endDate > last.endDate) last.endDate = block.endDate
      continue
    }
    out.push({ ...block })
  }
  return out
}
