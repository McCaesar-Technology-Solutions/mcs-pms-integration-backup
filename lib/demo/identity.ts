/**
 * Demo session identity — the only place that maps `demo_role` to a profile/guest.
 * Live callers must not read the cookie; this module no-ops unless demo is on.
 */
import { DEMO_GUEST_ID } from '@/lib/demo/constants'
import { isDemoMode } from '@/lib/demo/enabled'
import { DEMO_GUEST } from '@/lib/demo/fixtures'
import { demoProfileForPersona } from '@/lib/demo/profiles'
import { getDemoPersona } from '@/lib/demo/session'
import type { Guest, Profile, UserRole } from '@/types'

export function isDemoSession(): boolean {
  return isDemoMode()
}

export async function loadDemoStaffIdentity(): Promise<{
  profile: Profile
  user: { id: string }
} | null> {
  if (!isDemoMode()) return null
  const persona = await getDemoPersona()
  if (!persona || persona === 'guest') return null
  const profile = demoProfileForPersona(persona)
  if (!profile || profile.is_active === false) return null
  return { profile, user: { id: profile.id } }
}

export async function loadDemoGuestId(): Promise<string | null> {
  if (!isDemoMode()) return null
  const persona = await getDemoPersona()
  return persona === 'guest' ? DEMO_GUEST_ID : null
}

export async function loadDemoGuestPortal(): Promise<{
  guest: Guest
  roomNumber: string
} | null> {
  if (!isDemoMode()) return null
  const persona = await getDemoPersona()
  if (persona !== 'guest') return null
  return { guest: DEMO_GUEST, roomNumber: '101' }
}

export function demoStaffMatchesRoles(
  profile: Profile,
  roles?: UserRole[],
): boolean {
  if (roles && !roles.includes(profile.role)) return false
  return true
}
