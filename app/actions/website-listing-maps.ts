'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog } from '@/lib/audit/log'
import { planWebsiteListingUpsert } from '@/lib/website/listing-map-upsert'

export type WebsiteListingMapActionResult = { success: true } | { success: false; error: string }

const upsertSchema = z.object({
  hotelId: z.string().uuid(),
  websitePropertyId: z.string().uuid(),
  websiteSlug: z.string().trim().max(120).optional().or(z.literal('')),
  roomId: z.string().uuid().optional().or(z.literal('')),
  roomCategoryId: z.string().uuid().optional().or(z.literal('')),
})

const idSchema = z.object({
  hotelId: z.string().uuid(),
  mapId: z.string().uuid(),
})

function revalidate() {
  revalidatePath('/owner/settings')
}

async function requireOwner(hotelId: string) {
  const result = await requireVerifiedStaff()
  if (!result.ok || !result.profile) {
    return { profile: null as null, error: 'Not authorized.' }
  }
  if (result.profile.role !== 'owner' || result.profile.hotel_id !== hotelId) {
    return { profile: null, error: 'Only the property owner can map website listings.' }
  }
  return { profile: result.profile, error: null }
}

export async function upsertWebsiteListingMap(input: unknown): Promise<WebsiteListingMapActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = upsertSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid listing map.' }
  }

  const { profile, error } = await requireOwner(parsed.data.hotelId)
  if (!profile) return { success: false, error: error }

  const roomId = parsed.data.roomId ? parsed.data.roomId : null
  const roomCategoryId = parsed.data.roomCategoryId ? parsed.data.roomCategoryId : null
  const admin = createAdminClient()

  const [{ data: rooms }, { data: categories }, { data: existingMaps }] = await Promise.all([
    admin.from('rooms').select('id, hotel_id, category_id').eq('hotel_id', parsed.data.hotelId),
    admin.from('room_categories').select('id, hotel_id, name').eq('hotel_id', parsed.data.hotelId),
    admin
      .from('website_listing_maps')
      .select('id, hotel_id, room_id, room_category_id, website_property_id, is_active'),
  ])

  const plan = planWebsiteListingUpsert({
    hotelId: parsed.data.hotelId,
    websitePropertyId: parsed.data.websitePropertyId,
    roomId,
    roomCategoryId,
    rooms: (rooms ?? []).map((row) => ({
      id: row.id,
      hotelId: row.hotel_id,
      categoryId: row.category_id,
    })),
    categories: (categories ?? []).map((row) => ({
      id: row.id,
      hotelId: row.hotel_id,
      name: row.name,
    })),
    existingMaps: (existingMaps ?? []).map((row) => ({
      id: row.id,
      websitePropertyId: row.website_property_id,
      hotelId: row.hotel_id,
      roomId: row.room_id,
      roomCategoryId: row.room_category_id,
      isActive: row.is_active,
    })),
  })
  if (!plan.ok) return { success: false, error: plan.error }

  const slug = parsed.data.websiteSlug?.trim() || null
  const existing = (existingMaps ?? []).find(
    (row) => row.website_property_id === parsed.data.websitePropertyId,
  )

  if (existing) {
    const { error: updateError } = await admin
      .from('website_listing_maps')
      .update({
        room_id: plan.roomId,
        room_category_id: plan.roomCategoryId,
        website_slug: slug,
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
    if (updateError) return { success: false, error: updateError.message }
  } else {
    const { error: insertError } = await admin.from('website_listing_maps').insert({
      hotel_id: parsed.data.hotelId,
      room_id: plan.roomId,
      room_category_id: plan.roomCategoryId,
      website_property_id: parsed.data.websitePropertyId,
      website_slug: slug,
      is_active: true,
    })
    if (insertError) return { success: false, error: insertError.message }
  }

  void writeAuditLog({
    hotelId: parsed.data.hotelId,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'hotel',
    entityId: parsed.data.hotelId,
    action: 'website_listing_mapped',
    summary: `Mapped website listing ${parsed.data.websitePropertyId}`,
  })

  void import('@/lib/website/push-occupancy').then(({ scheduleWebsiteOccupancyPush }) => {
    scheduleWebsiteOccupancyPush(parsed.data.hotelId)
  })

  revalidate()
  return { success: true }
}

export async function deleteWebsiteListingMap(input: unknown): Promise<WebsiteListingMapActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = idSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid listing map.' }
  }

  const { profile, error } = await requireOwner(parsed.data.hotelId)
  if (!profile) return { success: false, error: error }

  const admin = createAdminClient()
  const { data: mapRow } = await admin
    .from('website_listing_maps')
    .select('website_property_id')
    .eq('id', parsed.data.mapId)
    .eq('hotel_id', parsed.data.hotelId)
    .maybeSingle()

  const { error: deleteError } = await admin
    .from('website_listing_maps')
    .delete()
    .eq('id', parsed.data.mapId)
    .eq('hotel_id', parsed.data.hotelId)

  if (deleteError) return { success: false, error: deleteError.message }

  if (mapRow?.website_property_id) {
    void import('@/lib/website/push-occupancy').then(
      async ({ clearWebsiteOccupancyForProperty, pushWebsiteOccupancyForHotel }) => {
        const { clearWebsiteListingMap } = await import('@/lib/website/push-listing-maps')
        await clearWebsiteListingMap(mapRow.website_property_id)
        await clearWebsiteOccupancyForProperty(mapRow.website_property_id)
        await pushWebsiteOccupancyForHotel(parsed.data.hotelId)
      },
    )
  }

  revalidate()
  return { success: true }
}

export async function syncWebsiteOccupancyNow(input: unknown): Promise<WebsiteListingMapActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = z.object({ hotelId: z.string().uuid() }).safeParse(input)
  if (!parsed.success) {
    return { success: false, error: 'Invalid hotel.' }
  }

  const { profile, error } = await requireOwner(parsed.data.hotelId)
  if (!profile) return { success: false, error: error }

  const { pushWebsiteOccupancyForHotel } = await import('@/lib/website/push-occupancy')
  const result = await pushWebsiteOccupancyForHotel(parsed.data.hotelId)
  if (!result.ok) {
    return { success: false, error: result.error }
  }

  return { success: true }
}
