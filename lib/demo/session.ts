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

/** True when `/` should strip query and drop `demo_role` (picker never inherits a leftover persona). */
export function demoPickerMustReset(
  pathname: string,
  searchParams: { get: (key: string) => string | null },
  hasPersona: boolean,
): boolean {
  if (pathname !== '/' && pathname !== '') return false
  const hasFresh = searchParams.get('fresh') === '1' || searchParams.get('switch') === '1'
  return hasFresh || hasPersona
}

/** Session cookie — cleared when the browser closes, and always on `/` entry. */
export function demoCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
  }
}
