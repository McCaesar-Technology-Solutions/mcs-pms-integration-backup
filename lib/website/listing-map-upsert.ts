/**
 * Owner mapping rules for website listings.
 * New maps must name a PMS category. Existing hotel-only rows are left as-is
 * until an owner picks a category. This does not assign rooms to reservations.
 */

export type ListingMapRoom = {
  id: string
  hotelId: string
  categoryId: string | null
  number?: string
}

export type ListingMapCategory = {
  id: string
  hotelId: string
  name: string
}

export type ExistingListingMap = {
  id: string
  websitePropertyId: string
  hotelId: string
  roomId: string | null
  roomCategoryId: string | null
  isActive: boolean
}

export type ListingMapUpsertPlan =
  | {
      ok: true
      roomId: string | null
      roomCategoryId: string | null
      resolvingExisting: boolean
      preservedHotelOnly: boolean
    }
  | { ok: false; code: string; error: string }

export function listingMapNeedsCategory(map: Pick<ExistingListingMap, 'roomCategoryId' | 'isActive'>): boolean {
  return map.isActive && !map.roomCategoryId
}

export function planWebsiteListingUpsert(input: {
  hotelId: string
  websitePropertyId: string
  roomId: string | null
  roomCategoryId: string | null
  rooms: ListingMapRoom[]
  categories: ListingMapCategory[]
  existingMaps: ExistingListingMap[]
}): ListingMapUpsertPlan {
  const existing = input.existingMaps.find(
    (row) => row.websitePropertyId === input.websitePropertyId,
  )
  if (existing && existing.hotelId !== input.hotelId) {
    return {
      ok: false,
      code: 'LISTING_TAKEN',
      error: 'That website listing is already mapped to another property.',
    }
  }

  const roomId = input.roomId
  let categoryId = input.roomCategoryId

  if (roomId) {
    const room = input.rooms.find((row) => row.id === roomId)
    if (!room || room.hotelId !== input.hotelId) {
      return { ok: false, code: 'INVALID_ROOM', error: 'Room not found on this property.' }
    }
    if (!room.categoryId) {
      return {
        ok: false,
        code: 'ROOM_NO_CATEGORY',
        error: 'That room has no accommodation category. Assign the room to a category first.',
      }
    }
    if (categoryId && categoryId !== room.categoryId) {
      return {
        ok: false,
        code: 'CATEGORY_MISMATCH',
        error: 'The selected room is not in the selected category.',
      }
    }
    categoryId = room.categoryId
  }

  if (!categoryId && existing?.roomCategoryId) {
    categoryId = existing.roomCategoryId
  }

  if (!categoryId) {
    if (existing) {
      return {
        ok: true,
        roomId,
        roomCategoryId: null,
        resolvingExisting: false,
        preservedHotelOnly: true,
      }
    }
    return {
      ok: false,
      code: 'NO_CATEGORY',
      error: 'Choose an accommodation category. Every website listing maps to one PMS category.',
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
      error: 'The selected category does not belong to this property.',
    }
  }

  const duplicate = input.existingMaps.find(
    (row) =>
      row.isActive &&
      row.roomCategoryId === categoryId &&
      row.websitePropertyId !== input.websitePropertyId,
  )
  if (duplicate) {
    return {
      ok: false,
      code: 'DUPLICATE_CATEGORY',
      error: 'That category is already mapped to another website listing.',
    }
  }

  return {
    ok: true,
    roomId,
    roomCategoryId: categoryId,
    resolvingExisting: Boolean(existing && listingMapNeedsCategory(existing)),
    preservedHotelOnly: false,
  }
}
