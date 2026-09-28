'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import { createAdminClient } from '@/lib/supabase/admin'
import { ensureGuestPortalSlug } from '@/lib/guest-portal'
import { ensureDefaultGuestRules } from '@/lib/data/guest-rules'
import { seedDefaultRoomCategories } from '@/lib/data/room-categories'
import { getManagerAssignedProperties, getOwnerProperties, ownerOwnsHotel } from '@/lib/data/properties'
import { listAssignmentsForProfile } from '@/lib/data/staff-assignments'
import { decideManagerHotelSwitch } from '@/lib/staff-assignments/rules'
import { createPropertySchema } from '@/lib/validations'
import {
  PROPERTY_IMAGE_BUCKET,
  propertyImagePublicUrl,
  propertyImageStoragePath,
} from '@/lib/properties/image-storage'
import { validateFileSignature } from '@/lib/security/file-signature'
import type { Property } from '@/types'

export type PropertyActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string }

function revalidateOwnerViews() {
  const paths = [
    '/owner/dashboard',
    '/owner/rooms',
    '/owner/reservations',
    '/owner/staff',
    '/owner/billing',
    '/owner/analytics',
    '/owner/gra-reports',
    '/owner/settings',
    '/owner/guests',
  ]
  for (const path of paths) revalidatePath(path)
}

function revalidateManagerViews() {
  const paths = [
    '/manager/dashboard',
    '/manager/rooms',
    '/manager/reservations',
    '/manager/staff',
    '/manager/invoices',
    '/manager/guests',
    '/manager/housekeeping',
    '/manager/complaints',
    '/manager/inventory',
    '/manager/payroll',
    '/manager/access',
    '/manager/messages',
  ]
  for (const path of paths) revalidatePath(path)
}

async function requireOwner() {
  const result = await requireVerifiedStaff({ roles: ['owner'] })
  if (!result.ok) return { supabase: result.supabase, profile: null, userId: null }
  return { supabase: result.supabase, profile: result.profile, userId: result.userId }
}

function propertyCode(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 4) || 'MOJO'
  )
}

async function seedRooms(hotelId: string, totalRooms: number, ownerId: string) {
  const admin = createAdminClient()
  const standardCategoryId = await seedDefaultRoomCategories(admin, hotelId)
  if (!standardCategoryId) {
    throw new Error('Could not create default room categories.')
  }

  const { data: standardCategory } = await admin
    .from('room_categories')
    .select('id, default_nightly_rate')
    .eq('hotel_id', hotelId)
    .eq('name', 'Standard')
    .maybeSingle()

  const categoryId = standardCategory?.id ?? standardCategoryId
  const nightlyRate = Number(standardCategory?.default_nightly_rate ?? 250)

  const rooms = Array.from({ length: totalRooms }, (_, i) => ({
    hotel_id: hotelId,
    number: String(i + 1),
    floor: 1,
    category_id: categoryId,
    nightly_rate: nightlyRate,
    status: 'available' as const,
    updated_by: ownerId,
  }))
  const { error } = await admin.from('rooms').insert(rooms)
  if (error) throw new Error(error.message)
}

export async function fetchOwnerProperties(): Promise<PropertyActionResult<Property[]>> {
  const auth = await requireVerifiedStaff({ roles: ['owner'] })
  if (!auth.ok) {
    return { success: false, error: auth.error ?? 'Not authorized.' }
  }

  try {
    const properties = await getOwnerProperties()
    return { success: true, data: properties }
  } catch (err) {
    console.error('[properties] fetchOwnerProperties failed:', err)
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not load properties.',
    }
  }
}

export async function fetchManagerAssignedProperties(): Promise<PropertyActionResult<Property[]>> {
  const auth = await requireVerifiedStaff({ roles: ['manager'] })
  if (!auth.ok) {
    return { success: false, error: auth.error ?? 'Not authorized.' }
  }

  try {
    const properties = await getManagerAssignedProperties()
    return { success: true, data: properties }
  } catch (err) {
    console.error('[properties] fetchManagerAssignedProperties failed:', err)
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not load properties.',
    }
  }
}

export async function createProperty(input: {
  name: string
  address: string
  city: string
  region: string
  totalRooms: number
}): Promise<PropertyActionResult<Property>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = createPropertySchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const { profile, userId } = await requireOwner()
  if (!profile || !userId) return { success: false, error: 'Only owners can add properties.' }

  const admin = createAdminClient()

  const { data: hotel, error: hotelError } = await admin
    .from('hotels')
    .insert({
      name: parsed.data.name.trim(),
      address: parsed.data.address.trim(),
      city: parsed.data.city.trim(),
      region: parsed.data.region.trim(),
      owner_id: userId,
    })
    .select('id, name, address, city, region')
    .single()

  if (hotelError || !hotel) {
    return { success: false, error: hotelError?.message ?? 'Could not create property.' }
  }

  await ensureGuestPortalSlug(hotel.id)
  await ensureDefaultGuestRules(hotel.id)

  try {
    await seedRooms(hotel.id, parsed.data.totalRooms, userId)
  } catch (e) {
    await admin.from('hotels').delete().eq('id', hotel.id)
    return {
      success: false,
      error: e instanceof Error ? e.message : 'Could not create rooms for this property.',
    }
  }

  const { error: profileError } = await admin
    .from('profiles')
    .update({ hotel_id: hotel.id })
    .eq('id', userId)

  if (profileError) {
    await admin.from('rooms').delete().eq('hotel_id', hotel.id)
    await admin.from('hotels').delete().eq('id', hotel.id)
    return { success: false, error: 'Property created but could not activate it.' }
  }

  revalidateOwnerViews()

  const { count: roomCount } = await admin
    .from('rooms')
    .select('id', { count: 'exact', head: true })
    .eq('hotel_id', hotel.id)

  const property: Property = {
    id: hotel.id,
    name: hotel.name,
    code: propertyCode(hotel.name),
    address: hotel.address ?? '',
    city: hotel.city ?? parsed.data.city,
    region: hotel.region ?? parsed.data.region,
    totalRooms: roomCount ?? 0,
    imageUrl: null,
  }

  return { success: true, data: property }
}

export async function uploadPropertyProfileImage(
  hotelId: string,
  formData: FormData,
): Promise<PropertyActionResult<{ imageUrl: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireOwner()
  if (!profile || !userId) return { success: false, error: 'Only owners can upload property images.' }

  if (!(await ownerOwnsHotel(userId, hotelId))) {
    return { success: false, error: 'You do not have access to this property.' }
  }

  const file = formData.get('file')
  if (!file || !(file instanceof File)) {
    return { success: false, error: 'No image file provided.' }
  }

  const allowed = ['image/jpeg', 'image/png', 'image/webp']
  if (!allowed.includes(file.type)) {
    return { success: false, error: 'Use JPEG, PNG, or WebP.' }
  }
  if (file.size > 5 * 1024 * 1024) {
    return { success: false, error: 'Image must be 5 MB or smaller.' }
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const sniffed = validateFileSignature(buffer, ['image/jpeg', 'image/png', 'image/webp'])
  if (!sniffed) {
    return { success: false, error: 'Use JPEG, PNG, or WebP.' }
  }

  const ext = sniffed === 'image/png' ? 'png' : sniffed === 'image/webp' ? 'webp' : 'jpg'
  const path = propertyImageStoragePath(hotelId, ext)

  const admin = createAdminClient()

  const { data: existing } = await admin
    .from('hotels')
    .select('profile_image_path')
    .eq('id', hotelId)
    .maybeSingle()

  const { error: uploadError } = await admin.storage.from(PROPERTY_IMAGE_BUCKET).upload(path, buffer, {
    contentType: sniffed,
    upsert: false,
  })

  if (uploadError) {
    return { success: false, error: uploadError.message ?? 'Could not upload image.' }
  }

  const { error: updateError } = await admin
    .from('hotels')
    .update({ profile_image_path: path })
    .eq('id', hotelId)

  if (updateError) {
    await admin.storage.from(PROPERTY_IMAGE_BUCKET).remove([path])
    return { success: false, error: updateError.message }
  }

  if (existing?.profile_image_path && existing.profile_image_path !== path) {
    await admin.storage.from(PROPERTY_IMAGE_BUCKET).remove([existing.profile_image_path])
  }

  revalidateOwnerViews()
  return { success: true, data: { imageUrl: propertyImagePublicUrl(path) ?? '' } }
}

export async function clearPropertyProfileImage(
  hotelId: string,
): Promise<PropertyActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireOwner()
  if (!profile || !userId) return { success: false, error: 'Only owners can update property images.' }

  if (!(await ownerOwnsHotel(userId, hotelId))) {
    return { success: false, error: 'You do not have access to this property.' }
  }

  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('hotels')
    .select('profile_image_path')
    .eq('id', hotelId)
    .maybeSingle()

  const { error: updateError } = await admin
    .from('hotels')
    .update({ profile_image_path: null })
    .eq('id', hotelId)

  if (updateError) return { success: false, error: updateError.message }

  if (existing?.profile_image_path) {
    await admin.storage.from(PROPERTY_IMAGE_BUCKET).remove([existing.profile_image_path])
  }

  revalidateOwnerViews()
  return { success: true }
}

export async function switchActiveProperty(hotelId: string): Promise<PropertyActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const auth = await requireVerifiedStaff({ roles: ['owner', 'manager'] })
  if (!auth.ok) return { success: false, error: auth.error ?? 'Not authorized.' }

  const { profile, userId } = auth

  if (profile.role === 'owner') {
    if (!(await ownerOwnsHotel(userId, hotelId))) {
      return { success: false, error: 'You do not have access to that property.' }
    }
  } else {
    const assignments = await listAssignmentsForProfile(userId)
    const decision = decideManagerHotelSwitch({
      targetHotelId: hotelId,
      assignedHotelIds: assignments.map((row) => row.hotel_id),
    })
    if (!decision.ok) return { success: false, error: decision.error }
  }

  const admin = createAdminClient()
  const { error } = await admin.from('profiles').update({ hotel_id: hotelId }).eq('id', userId)

  if (error) return { success: false, error: 'Could not switch property.' }

  revalidatePath('/', 'layout')
  if (profile.role === 'owner') revalidateOwnerViews()
  else revalidateManagerViews()
  return { success: true }
}
