import { createAdminClient } from '@/lib/supabase/admin'
import { isDemoMode } from '@/lib/demo/enabled'
import { getWebsiteAppUrl, getWebsiteSyncSecret } from '@/lib/env'
import { resolveListingCategoryIdentity } from '@/lib/website/listing-category-identity'
import { resolveRoomRates } from '@/lib/pricing/room-rates'
import { buildListingPricingPayload, type ListingPricingPayload } from '@/lib/website/listing-pricing'

export type PushListingMapsResult =
  | { ok: true; properties: number }
  | { ok: false; error: string; code: string }

export type ListingMapPayload = {
  tenant: 'production' | 'demo'
  active: boolean
  propertyId: string
  hotelId?: string
  categoryId?: string
  categoryName?: string | null
  sellableUnitCount?: number | null
  capacityVerified?: boolean
  pricing?: ListingPricingPayload
}

export function buildListingMapPushPayload(
  propertyId: string,
  identity: {
    hotelId: string
    categoryId: string
    categoryName: string
    sellableUnitCount: number
  },
  pricing?: ListingPricingPayload,
): ListingMapPayload {
  return {
    tenant: 'production',
    active: true,
    propertyId,
    hotelId: identity.hotelId,
    categoryId: identity.categoryId,
    categoryName: identity.categoryName,
    sellableUnitCount: identity.sellableUnitCount,
    capacityVerified: true,
    ...(pricing ? { pricing } : {}),
  }
}

export function listingMapPayloadGuestKeys(payload: ListingMapPayload): string[] {
  return Object.keys(payload).filter((key) =>
    /guest|email|phone|name|reservation/i.test(key) && key !== 'categoryName',
  )
}

export async function postListingMapToWebsite(
  payload: ListingMapPayload,
  origin = getWebsiteAppUrl(),
  secret = getWebsiteSyncSecret(),
) {
  if (!origin || !secret) {
    return { ok: false as const, error: 'Website listing map push is not configured.', code: 'UNCONFIGURED' }
  }

  const response = await fetch(`${origin}/api/pms/listing-maps`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload),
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

export async function clearWebsiteListingMap(propertyId: string): Promise<PushListingMapsResult> {
  if (isDemoMode()) {
    return { ok: false, error: 'Demo PMS cannot update the Mojo website.', code: 'DEMO_BLOCKED' }
  }
  const posted = await postListingMapToWebsite({
    tenant: 'production',
    active: false,
    propertyId,
  })
  if (!posted.ok) return posted
  return { ok: true, properties: 1 }
}

export async function pushWebsiteListingMapsForHotel(hotelId: string): Promise<PushListingMapsResult> {
  if (isDemoMode()) {
    return { ok: false, error: 'Demo PMS cannot update the Mojo website.', code: 'DEMO_BLOCKED' }
  }

  const secret = getWebsiteSyncSecret()
  const origin = getWebsiteAppUrl()
  if (!secret || !origin) {
    return { ok: false, error: 'Set WEBSITE_APP_URL and WEBSITE_SYNC_SECRET to push listing maps.', code: 'UNCONFIGURED' }
  }

  const admin = createAdminClient()
  const { data: maps, error: mapError } = await admin
    .from('website_listing_maps')
    .select('website_property_id, room_id, hotel_id, room_category_id, is_active')
    .eq('hotel_id', hotelId)

  if (mapError) {
    return { ok: false, error: mapError.message, code: 'MAP_QUERY_FAILED' }
  }

  const [{ data: rooms }, { data: categories }] = await Promise.all([
    admin.from('rooms').select('id, hotel_id, category_id, status').eq('hotel_id', hotelId),
    admin
      .from('room_categories')
      .select(
        'id, hotel_id, name, default_nightly_rate, default_weekly_rate, default_monthly_rate, default_annual_rate',
      )
      .eq('hotel_id', hotelId),
  ])

  const identityRooms = (rooms ?? []).map((room) => ({
    id: room.id,
    hotelId: room.hotel_id,
    categoryId: room.category_id,
    status: room.status,
  }))
  const identityCategories = (categories ?? []).map((category) => ({
    id: category.id,
    hotelId: category.hotel_id,
    name: category.name,
  }))
  const categoryRates = new Map(
    (categories ?? []).map((category) => [
      category.id,
      resolveRoomRates(null, {
        default_nightly_rate: category.default_nightly_rate,
        default_weekly_rate: category.default_weekly_rate,
        default_monthly_rate: category.default_monthly_rate,
        default_annual_rate: category.default_annual_rate,
      }),
    ]),
  )

  let postedProperties = 0
  for (const map of maps ?? []) {
    if (!map.is_active) {
      const posted = await postListingMapToWebsite({
        tenant: 'production',
        active: false,
        propertyId: map.website_property_id,
      })
      if (!posted.ok) return posted
      postedProperties += 1
      continue
    }

    const identity = resolveListingCategoryIdentity({
      hotelId,
      roomId: map.room_id,
      roomCategoryId: map.room_category_id ?? null,
      categories: identityCategories,
      rooms: identityRooms,
    })
    if (!identity.ok) {
      if (identity.code === 'NO_CATEGORY') continue
      return { ok: false, error: identity.error, code: identity.code }
    }

    const rates = categoryRates.get(identity.categoryId)
    const priced = rates ? buildListingPricingPayload(rates) : null
    const posted = await postListingMapToWebsite(
      buildListingMapPushPayload(
        map.website_property_id,
        identity,
        priced?.ok ? priced.pricing : undefined,
      ),
    )
    if (!posted.ok) return posted
    postedProperties += 1
  }

  return { ok: true, properties: postedProperties }
}
