/**
 * Auth entry URLs for live vs demo. Layouts and unauthenticated redirects
 * use these instead of inline `isDemoMode() ? '/' : '/login'`.
 */
import { getDemoProductName, isDemoMode } from '@/lib/demo/enabled'

export function loginPath(): string {
  return isDemoMode() ? '/' : '/login'
}

/** Error chrome and “start over” — demo always re-picks a role. */
export function loginPathFresh(): string {
  return isDemoMode() ? '/?fresh=1' : '/login'
}

export function loginLabel(): string {
  return isDemoMode() ? 'Choose role' : 'Sign in'
}

export function unauthenticatedHomePath(): string {
  return isDemoMode() ? '/?fresh=1' : '/'
}

export function staffShellSession(): {
  demoMode: boolean
  enableRealtime: boolean
  productName: string
} {
  const demoMode = isDemoMode()
  return {
    demoMode,
    enableRealtime: !demoMode,
    productName: demoMode ? getDemoProductName() : 'MOJO',
  }
}
