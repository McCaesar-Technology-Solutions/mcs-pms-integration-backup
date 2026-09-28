import { createAdminClient } from '@/lib/supabase/admin'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoHotelFollowBySlug } from '@/lib/demo/page-data'

export interface HotelFollowPublic {
  hotelName: string
  slug: string
}

/** Public follow/review page — hotel name only, no guest data. */
export async function getHotelFollowBySlug(slug: string): Promise<HotelFollowPublic | null> {
  {
    const demo = demoRead(() => getDemoHotelFollowBySlug(slug))
    if (isDemoHit(demo)) return demo
  }
  const admin = createAdminClient()
  const { data } = await admin
    .from('hotels')
    .select('name, guest_portal_slug')
    .eq('guest_portal_slug', slug)
    .maybeSingle()

  if (!data?.guest_portal_slug) return null

  return { hotelName: data.name, slug: data.guest_portal_slug }
}
