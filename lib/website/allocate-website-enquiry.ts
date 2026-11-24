/**
 * Approval-time room allocation for website enquiries.
 *
 * Ingest records an unallocated inquiry (null room_id). Confirmation picks
 * one eligible physical room, writes room_id while status is still inquiry,
 * then transitions inquiry → confirmed. The GiST exclusion constraint is the
 * last lock: two simultaneous approvals cannot both confirm the same room.
 *
 * Quantity greater than one is schema-ready in selectMappedRooms but rejected
 * until a later checkpoint enables it.
 */

export const WEBSITE_ENQUIRY_QUANTITY = 1
export const ALLOCATION_CONFLICT_RETRY_LIMIT = 20

export type MappedRoomCandidate = {
  id: string
  hotelId: string
  categoryId: string | null
  /** False when occupancy or room status already makes the room unsellable. */
  eligible: boolean
}

export function assertWebsiteEnquiryQuantity(
  value: unknown,
): { ok: true; quantity: number } | { ok: false; error: string; code: string } {
  const n = value === undefined || value === null ? WEBSITE_ENQUIRY_QUANTITY : value
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1) {
    return { ok: false, error: 'Invalid quantity.', code: 'INVALID' }
  }
  if (n !== WEBSITE_ENQUIRY_QUANTITY) {
    return {
      ok: false,
      error: 'This stay is requested as a single unit.',
      code: 'QUANTITY_UNSUPPORTED',
    }
  }
  return { ok: true, quantity: n }
}

/**
 * One room per enquiry.
 *
 * A null category keeps the legacy map:
 * - a mapped room is used only when it belongs to the hotel and is eligible;
 * - no mapped room uses the first eligible room in the hotel, in the order given.
 *
 * A set category never selects a room outside that category or hotel.
 * An ineligible mapped room is not replaced by a room from another category.
 */
export function selectMappedRoom(input: {
  hotelId: string
  roomCategoryId: string | null
  mappedRoomId: string | null
  categoryHotelId: string | null
  rooms: MappedRoomCandidate[]
}): { ok: true; roomId: string } | { ok: false; error: string; code: string } {
  const many = selectMappedRooms({ ...input, quantity: WEBSITE_ENQUIRY_QUANTITY })
  if (!many.ok) return many
  return { ok: true, roomId: many.roomIds[0] }
}

/** Quantity-aware picker. Today only quantity 1 is accepted. */
export function selectMappedRooms(input: {
  hotelId: string
  roomCategoryId: string | null
  mappedRoomId: string | null
  categoryHotelId: string | null
  rooms: MappedRoomCandidate[]
  quantity?: number
}): { ok: true; roomIds: string[] } | { ok: false; error: string; code: string } {
  const quantity = input.quantity ?? WEBSITE_ENQUIRY_QUANTITY
  const allowed = assertWebsiteEnquiryQuantity(quantity)
  if (!allowed.ok) return allowed

  if (input.roomCategoryId) {
    if (!input.categoryHotelId || input.categoryHotelId !== input.hotelId) {
      return {
        ok: false,
        error: 'The mapped category does not belong to this hotel.',
        code: 'CATEGORY_MISMATCH',
      }
    }
  }

  if (input.mappedRoomId) {
    const room = input.rooms.find((candidate) => candidate.id === input.mappedRoomId)
    if (!room || room.hotelId !== input.hotelId) {
      return { ok: false, error: 'The mapped room is not in this hotel.', code: 'ROOM_UNAVAILABLE' }
    }
    if (input.roomCategoryId && room.categoryId !== input.roomCategoryId) {
      return {
        ok: false,
        error: 'The mapped room is not in the mapped category.',
        code: 'CATEGORY_MISMATCH',
      }
    }
    if (!room.eligible) {
      return { ok: false, error: 'The mapped room is not available for those dates.', code: 'ROOM_UNAVAILABLE' }
    }
    return { ok: true, roomIds: [room.id] }
  }

  const eligible = input.rooms.filter(
    (room) =>
      room.eligible &&
      room.hotelId === input.hotelId &&
      (input.roomCategoryId ? room.categoryId === input.roomCategoryId : true),
  )
  if (eligible.length < quantity) {
    return {
      ok: false,
      error: input.roomCategoryId
        ? 'No room in the mapped category is available for those dates.'
        : 'No rooms available for those dates.',
      code: 'ROOM_UNAVAILABLE',
    }
  }
  return { ok: true, roomIds: eligible.slice(0, quantity).map((room) => room.id) }
}

/** After GiST rejects a room, keep trying other eligible rooms in the same category. */
export function roomsAfterConflict(
  rooms: MappedRoomCandidate[],
  conflictRoomId: string,
): MappedRoomCandidate[] {
  return rooms.map((room) => (room.id === conflictRoomId ? { ...room, eligible: false } : room))
}

export function nextRoomAfterConflict(
  rooms: MappedRoomCandidate[],
  conflictRoomId: string,
  pick: {
    hotelId: string
    roomCategoryId: string | null
    mappedRoomId: string | null
    categoryHotelId: string | null
  },
): { ok: true; roomId: string } | { ok: false; error: string; code: string } {
  return selectMappedRoom({
    ...pick,
    mappedRoomId: pick.mappedRoomId === conflictRoomId ? null : pick.mappedRoomId,
    rooms: roomsAfterConflict(rooms, conflictRoomId),
  })
}
