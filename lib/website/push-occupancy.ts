import { createAdminClient } from '@/lib/supabase/admin'
import { getOccupancySpans } from '@/lib/data/occupancy'
import { isDemoMode } from '@/lib/demo/enabled'
import { getWebsiteAppUrl, getWebsiteSyncSecret } from '@/lib/env'
import { roomStatusBlocksAssignment } from '@/lib/rooms/sellable'
import { pushWebsiteListingMapsForHotel } from '@/lib/website/push-listing-maps'
import {
  listingOccupancyBlocks,
  type WebsiteOccupancyBlock,
} from '@/lib/website/occupancy-blocks'

export type PushOccupancyResult =
  | { ok: true; properties: number; blocks: number }
  | { ok: false; error: string; code: string }

async function postOccupancyToWebsite(propertyId: string, blocks: WebsiteOccupancyBlock[]) {
  const origin = getWebsiteAppUrl()
  const secret = getWebsiteSyncSecret()
  if (!origin || !secret) {
    return { ok: false as const, error: 'Website occupancy push is not configured.', code: 'UNCONFIGURED' }
  }

  const response = await fetch(`${origin}/api/pms/occupancy`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ propertyId, blocks }),
  })

  const json = (await response.json().catch(() => ({}))) as { error?: string; code?: string }
  if (!response.ok) {
    return {
      ok: false as const,
      error: json.error ?? `Website responded ${response.status}`,
      code: json.code ?? 'WEBSITE_ERROR',
    }
  }
  return { ok: true as const }
}

/** Clear PMS-sourced blocks for one website property (e.g. after unmapping). */
export async function clearWebsiteOccupancyForProperty(propertyId: string): Promise<PushOccupancyResult> {
  const posted = await postOccupancyToWebsite(propertyId, [])
  if (!posted.ok) {
    return { ok: false, error: posted.error, code: posted.code }
  }
  return { ok: true, properties: 1, blocks: 0 }
}

/**
 * Recompute PMS occupancy for every active website listing on this hotel and push to the site.
 */
export async function pushWebsiteOccupancyForHotel(hotelId: string): Promise<PushOccupancyResult> {
  if (isDemoMode()) {
    return { ok: false, error: 'Demo PMS cannot update the Mojo website.', code: 'DEMO_BLOCKED' }
  }

  const secret = getWebsiteSyncSecret()
  const origin = getWebsiteAppUrl()
  if (!secret || !origin) {
    return { ok: false, error: 'Set WEBSITE_APP_URL and WEBSITE_SYNC_SECRET to push occupancy.', code: 'UNCONFIGURED' }
  }

  const mapsPush = await pushWebsiteListingMapsForHotel(hotelId)
  if (!mapsPush.ok && mapsPush.code === 'DEMO_BLOCKED') {
    return mapsPush
  }

  const admin = createAdminClient()
  const { data: maps, error: mapError } = await admin
    .from('website_listing_maps')
    .select('website_property_id, room_id, hotel_id, room_category_id')
    .eq('hotel_id', hotelId)
    .eq('is_active', true)

  if (mapError) {
    return { ok: false, error: mapError.message, code: 'MAP_QUERY_FAILED' }
  }
  if (!maps || maps.length === 0) {
    return { ok: true, properties: 0, blocks: 0 }
  }

  const [{ data: rooms }, { data: categories }, spans] = await Promise.all([
    admin.from('rooms').select('id, hotel_id, category_id, status').eq('hotel_id', hotelId),
    admin.from('room_categories').select('id, hotel_id').eq('hotel_id', hotelId),
    getOccupancySpans(admin, hotelId),
  ])
  const categoryHotel = new Map((categories ?? []).map((category) => [category.id, category.hotel_id]))
  const listingRooms = (rooms ?? []).map((room) => ({
    id: room.id,
    hotelId: room.hotel_id,
    categoryId: room.category_id,
    sellable: !roomStatusBlocksAssignment(room.status),
  }))

  let totalBlocks = 0
  let postedProperties = 0
  let failure: { error: string; code: string } | null = null
  for (const map of maps) {
    const categoryId = map.room_category_id ?? null
    const decision = listingOccupancyBlocks({
      hotelId,
      roomId: map.room_id,
      roomCategoryId: categoryId,
      categoryHotelId: categoryId ? (categoryHotel.get(categoryId) ?? null) : null,
      spans,
      rooms: listingRooms,
    })
    if (!decision.ok) {
      failure = { error: decision.error, code: decision.code }
      continue
    }

    const posted = await postOccupancyToWebsite(map.website_property_id, decision.blocks)
    if (!posted.ok) return posted
    postedProperties += 1
    totalBlocks += decision.blocks.length
  }

  if (failure) return { ok: false, error: failure.error, code: failure.code }
  if (!mapsPush.ok && mapsPush.code !== 'UNCONFIGURED') {
    return { ok: false, error: mapsPush.error, code: mapsPush.code }
  }
  return { ok: true, properties: postedProperties, blocks: totalBlocks }
}

/** Fire-and-forget after reservation changes. Never throws. */
export function scheduleWebsiteOccupancyPush(hotelId: string): void {
  void pushWebsiteOccupancyForHotel(hotelId).catch((err) => {
    console.error('[website-occupancy]', hotelId, err instanceof Error ? err.message : err)
  })
}

export async function pushWebsiteOccupancyForAllMappedHotels(): Promise<{
  hotels: number
  succeeded: number
  failed: number
  skipped: number
}> {
  const admin = createAdminClient()
  const { data: maps } = await admin
    .from('website_listing_maps')
    .select('hotel_id')
    .eq('is_active', true)

  const hotelIds = [...new Set((maps ?? []).map((m) => m.hotel_id))]
  let succeeded = 0
  let failed = 0
  let skipped = 0

  for (const hotelId of hotelIds) {
    const result = await pushWebsiteOccupancyForHotel(hotelId)
    if (result.ok) {
      if (result.properties === 0) skipped += 1
      else succeeded += 1
    } else if (result.code === 'UNCONFIGURED') {
      skipped += 1
      break
    } else {
      failed += 1
      console.error('[website-occupancy]', hotelId, result.error)
    }
  }

  return { hotels: hotelIds.length, succeeded, failed, skipped }
}
