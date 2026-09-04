import { isDemoMode, getDemoProductName } from '@/lib/demo/enabled'

/** Product chrome — Mojo in production deploys, Harbor (or env) in DEMO_MODE. */
export function getProductDisplayName(): string {
  if (isDemoMode()) return getDemoProductName()
  return 'MOJO'
}

export function getProductFullName(): string {
  if (isDemoMode()) {
    const name = getDemoProductName()
    return name.toLowerCase().includes('pms') ? name : `${name} PMS`
  }
  return 'MOJO Apartments'
}
