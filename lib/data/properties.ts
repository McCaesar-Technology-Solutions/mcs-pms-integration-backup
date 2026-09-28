import { createClient } from '@/lib/supabase/server'
import { tryCreateAdminClient } from '@/lib/supabase/admin'
import { getProfile } from '@/lib/auth/get-profile'
import { propertyImagePublicUrl } from '@/lib/properties/image-storage'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { DEMO_HOTEL_ANNEX_ID, DEMO_HOTEL_MAIN_ID } from '@/lib/demo/constants'
import { DEMO_PROFILES, DEMO_PROPERTIES } from '@/lib/demo/profiles'
import type { Hotel, Property } from '@/types'

async function getRoomCount(hotelId: string): Promise<number> {
  const admin = tryCreateAdminClient()
  if (!admin) return 0
  const { count } = await admin
    .from('rooms')
    .select('id', { count: 'exact', head: true })
    .eq('hotel_id', hotelId)
  return count ?? 0
}

function hotelToProperty(hotel: Hotel, roomCount: number): Property {
  const code = hotel.name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 4) || 'MOJO'

  return {
    id: hotel.id,
    name: hotel.name,
    code,
    address: hotel.address ?? '',
    city: hotel.city ?? 'Accra',
    region: hotel.region ?? 'Greater Accra',
    totalRooms: roomCount,
    imageUrl: propertyImagePublicUrl(hotel.profile_image_path),
  }
}

/** Hotels owned by the signed-in owner, with live room counts. */
export async function getOwnerProperties(): Promise<Property[]> {
  {
    const demo = demoRead(() => DEMO_PROPERTIES)
    if (isDemoHit(demo)) return demo
  }

  try {
    const profile = await getProfile()
    if (!profile || profile.role !== 'owner') return []

    const admin = tryCreateAdminClient()
    if (!admin) return []
  const { data: owned } = await admin
    .from('hotels')
    .select('*, rooms(count)')
    .eq('owner_id', profile.id)
    .order('name')

  const byId = new Map<string, Hotel>()
  for (const row of (owned ?? []) as Hotel[]) {
    byId.set(row.id, row)
  }

  // Include the active hotel even if owner_id was not backfilled yet (legacy rows).
  if (profile.hotel_id && !byId.has(profile.hotel_id)) {
    const { data: active } = await admin
      .from('hotels')
      .select('*')
      .eq('id', profile.hotel_id)
      .maybeSingle()

    if (active) {
      const hotel = active as Hotel
      byId.set(hotel.id, hotel)
      if (!hotel.owner_id) {
        await admin.from('hotels').update({ owner_id: profile.id }).eq('id', hotel.id)
      }
    }
  }

  const hotels = Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name))
  const counts = await Promise.all(hotels.map((h) => getRoomCount(h.id)))
  return hotels.map((hotel, i) => hotelToProperty(hotel, counts[i]))
  } catch (err) {
    console.error('[properties] getOwnerProperties failed:', err)
    return []
  }
}

/** Hotels a manager is assigned to, plus their current working hotel if missing. */
export async function getManagerAssignedProperties(): Promise<Property[]> {
  {
    const demo = demoRead(() => DEMO_PROPERTIES)
    if (isDemoHit(demo)) return demo
  }

  try {
    const profile = await getProfile()
    if (!profile || profile.role !== 'manager') return []

    const admin = tryCreateAdminClient()
    if (!admin) return []

    const { data: rows } = await admin
      .from('hotel_staff_assignments')
      .select('hotel_id')
      .eq('profile_id', profile.id)
      .eq('is_active', true)
      .eq('role', 'manager')

    const ids = [...new Set((rows ?? []).map((row) => row.hotel_id))]
    if (ids.length === 0 && profile.hotel_id) {
      ids.push(profile.hotel_id)
    }
    if (ids.length === 0) return []

    const { data: hotels } = await admin.from('hotels').select('*').in('id', ids).order('name')
    const list = (hotels ?? []) as Hotel[]
    const counts = await Promise.all(list.map((h) => getRoomCount(h.id)))
    return list.map((hotel, i) => hotelToProperty(hotel, counts[i]))
  } catch (err) {
    console.error('[properties] getManagerAssignedProperties failed:', err)
    return []
  }
}

/** Single assigned hotel for managers/technicians. */
export async function getAssignedProperty(): Promise<Property | null> {
  {
    const demo = demoRead(() => DEMO_PROPERTIES[0] ?? null)
    if (isDemoHit(demo)) return demo
  }

  const profile = await getProfile()
  if (!profile?.hotel_id) return null

  const supabase = await createClient()
  const { data } = await supabase.from('hotels').select('*').eq('id', profile.hotel_id).maybeSingle()

  if (!data) return null
  const roomCount = await getRoomCount(data.id)
  return hotelToProperty(data as Hotel, roomCount)
}

export async function ownerOwnsHotel(ownerId: string, hotelId: string): Promise<boolean> {
  {
    const demo = demoRead(() => {
      if (ownerId !== DEMO_PROFILES.owner.id) return false
      return hotelId === DEMO_HOTEL_MAIN_ID || hotelId === DEMO_HOTEL_ANNEX_ID
    })
    if (isDemoHit(demo)) return demo
  }

  const admin = tryCreateAdminClient()
  if (!admin) return false
  const { data: hotel } = await admin
    .from('hotels')
    .select('id, owner_id')
    .eq('id', hotelId)
    .maybeSingle()

  if (!hotel) return false
  if (hotel.owner_id === ownerId) return true
  if (hotel.owner_id && hotel.owner_id !== ownerId) return false

  const { data: ownerProfile } = await admin
    .from('profiles')
    .select('role, hotel_id')
    .eq('id', ownerId)
    .maybeSingle()

  if (ownerProfile?.role !== 'owner') return false

  const { data: linked } = await admin
    .from('profiles')
    .select('id')
    .eq('id', ownerId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!linked) return false

  await admin.from('hotels').update({ owner_id: ownerId }).eq('id', hotelId).is('owner_id', null)
  return true
}
