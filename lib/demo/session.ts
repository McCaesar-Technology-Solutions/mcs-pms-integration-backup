import { cookies } from 'next/headers'
import { DEMO_ROLE_COOKIE, type DemoPersona, isDemoPersona } from '@/lib/demo/constants'
import { isStaffRole } from '@/lib/auth/roles'
import type { UserRole } from '@/types'

export { isDemoPersona }

export async function getDemoPersona(): Promise<DemoPersona | null> {
  const store = await cookies()
  const raw = store.get(DEMO_ROLE_COOKIE)?.value
  return isDemoPersona(raw) ? raw : null
}

export async function getDemoStaffRole(): Promise<UserRole | null> {
  const persona = await getDemoPersona()
  if (!persona || persona === 'guest') return null
  return isStaffRole(persona) ? persona : null
}

export function demoCookieOptions(maxAgeSeconds = 60 * 60 * 8) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  }
}
