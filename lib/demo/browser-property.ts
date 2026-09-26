import { DEMO_HOTEL_MAIN_ID, type DemoPersona } from '@/lib/demo/constants'
import { DEMO_PROPERTIES, demoProfileForPersona } from '@/lib/demo/profiles'
import type { Profile, Property } from '@/types'

export interface DemoPropertySnapshot {
  profile: Profile | null
  properties: Property[]
  activeHotelId: string
}

/** Fixture property chrome for PropertyProvider — no cookies, no Supabase. */
export function demoPropertySnapshot(persona: DemoPersona | null): DemoPropertySnapshot {
  const profile = persona ? demoProfileForPersona(persona) : null
  const activeHotelId = profile?.hotel_id ?? DEMO_HOTEL_MAIN_ID
  return {
    profile,
    properties: DEMO_PROPERTIES,
    activeHotelId,
  }
}
