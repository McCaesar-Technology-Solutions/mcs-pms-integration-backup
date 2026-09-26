import { isDemoMode, getDemoProductName } from '@/lib/demo/enabled'

/** Product chrome — Mojo in production; roomtral (or env) in DEMO_MODE. */
export function getProductDisplayName(): string {
  if (isDemoMode()) return getDemoProductName()
  return 'MOJO'
}

export function getProductFullName(): string {
  if (isDemoMode()) return getDemoProductName()
  return 'MOJO Apartments'
}
