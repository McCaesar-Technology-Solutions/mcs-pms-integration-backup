import { roomStatusBlocksAssignment } from '@/lib/rooms/sellable'

export type ListingCategoryRoom = {
  id: string
  hotelId: string
  categoryId: string | null
  status: string | null
}

export type ListingCategoryRecord = {
  id: string
  hotelId: string
  name: string
}

export type ListingCategoryIdentity =
  | {
      ok: true
      hotelId: string
      categoryId: string
      categoryName: string
      sellableUnitCount: number
      physicalRoomCount: number
      capacityVerified: true
    }
  | { ok: false; code: string; error: string }

/**
 * Resolve a PMS listing map to the hotel/category pair the website may store.
 * Physical rooms stay in the PMS. Category ids come from PMS rows, not the browser.
 */
export function resolveListingCategoryIdentity(input: {
  hotelId: string
  roomId: string | null
  roomCategoryId: string | null
  categories: ListingCategoryRecord[]
  rooms: ListingCategoryRoom[]
}): ListingCategoryIdentity {
  const hotelRooms = input.rooms.filter((room) => room.hotelId === input.hotelId)
  let categoryId = input.roomCategoryId

  if (input.roomId) {
    const room = hotelRooms.find((row) => row.id === input.roomId)
    if (!room) {
      return { ok: false, code: 'INVALID_ROOM', error: 'Mapped room was not found on this hotel.' }
    }
    if (categoryId && room.categoryId && room.categoryId !== categoryId) {
      return { ok: false, code: 'CATEGORY_MISMATCH', error: 'Mapped room is not in the mapped category.' }
    }
    if (!categoryId) categoryId = room.categoryId
  }

  if (!categoryId) {
    return {
      ok: false,
      code: 'NO_CATEGORY',
      error: 'This listing has no PMS room category. Map a category or a room in a category.',
    }
  }

  const category = input.categories.find((row) => row.id === categoryId)
  if (!category) {
    return { ok: false, code: 'INVALID_CATEGORY', error: 'Category was not found.' }
  }
  if (category.hotelId !== input.hotelId) {
    return {
      ok: false,
      code: 'CATEGORY_MISMATCH',
      error: 'The mapped category does not belong to this hotel.',
    }
  }

  const inCategory = hotelRooms.filter((room) => room.categoryId === categoryId)
  const sellableUnitCount = inCategory.filter((room) => !roomStatusBlocksAssignment(room.status)).length

  return {
    ok: true,
    hotelId: input.hotelId,
    categoryId,
    categoryName: category.name,
    sellableUnitCount,
    physicalRoomCount: inCategory.length,
    capacityVerified: true,
  }
}
