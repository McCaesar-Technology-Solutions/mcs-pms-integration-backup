/**
 * Pure helpers: turn PMS occupancy spans into website availability ranges.
 * Date semantics match PMS / website: end_date is exclusive (checkout day free).
 */

export interface OccupancySpanLike {
  roomId: string
  checkIn: string
  checkOut: string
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
      reservationId: reservationIdsBySpan?.get(key) ?? null,
      notes: 'PMS occupancy',
    })
  }
  return mergeOverlappingBlocks(blocks)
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
