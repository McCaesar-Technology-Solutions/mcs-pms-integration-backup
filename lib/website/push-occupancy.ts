import { createAdminClient } from '@/lib/supabase/admin'
import { getOccupancySpans } from '@/lib/data/occupancy'
import { getWebsiteAppUrl, getWebsiteSyncSecret } from '@/lib/env'
import {
  blocksForMappedRoom,
  blocksWhenHotelFullyBooked,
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
  const secret = getWebsiteSyncSecret()
  const origin = getWebsiteAppUrl()
  if (!secret || !origin) {
    return { ok: false, error: 'Set WEBSITE_APP_URL and WEBSITE_SYNC_SECRET to push occupancy.', code: 'UNCONFIGURED' }
  }

  const admin = createAdminClient()
  const { data: maps, error: mapError } = await admin
    .from('website_listing_maps')
    .select('website_property_id, room_id, is_active')
    .eq('hotel_id', hotelId)
    .eq('is_active', true)

  if (mapError) {
    return { ok: false, error: mapError.message, code: 'MAP_QUERY_FAILED' }
  }
  if (!maps || maps.length === 0) {
    return { ok: true, properties: 0, blocks: 0 }
  }

  const [{ data: rooms }, spans] = await Promise.all([
    admin.from('rooms').select('id').eq('hotel_id', hotelId),
    getOccupancySpans(admin, hotelId),
  ])
  const roomIds = (rooms ?? []).map((r) => r.id)

  let totalBlocks = 0
  for (const map of maps) {
    const blocks = map.room_id
      ? blocksForMappedRoom(spans, map.room_id)
      : blocksWhenHotelFullyBooked(spans, roomIds)

    const posted = await postOccupancyToWebsite(map.website_property_id, blocks)
    if (!posted.ok) return posted
    totalBlocks += blocks.length
  }

  return { ok: true, properties: maps.length, blocks: totalBlocks }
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
