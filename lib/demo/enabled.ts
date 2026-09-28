/**
 * DEMO_MODE — fixture-backed role playground for investor / sales demos.
 * Must never run against a live Mojo production database.
 *
 * Contract: docs/adr/0007-demo-as-backend-adapter.md
 *           docs/specs/2026-09-demo-adapter.md
 */

import { ROOMTRAL_BRAND } from '@/lib/demo/brand'

export function isDemoMode(): boolean {
  const server = process.env.DEMO_MODE?.trim().toLowerCase() === 'true'
  const pub = process.env.NEXT_PUBLIC_DEMO_MODE?.trim().toLowerCase() === 'true'
  return server || pub
}

/** Browser/realtime must not construct supabase-js without keys, or in demo. */
export function shouldUseStubBrowserClient(): boolean {
  if (isDemoMode()) return true
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  return !url || !key
}

/** Display name for the demo product (not Mojo). Running text: Roomtral. */
export function getDemoProductName(): string {
  return process.env.DEMO_PRODUCT_NAME?.trim() || ROOMTRAL_BRAND.displayName
}

export function getDemoProductTagline(): string {
  return process.env.DEMO_PRODUCT_TAGLINE?.trim() || ROOMTRAL_BRAND.tagline
}

export function getDemoLogoSrc(): string {
  return process.env.DEMO_LOGO_SRC?.trim() || ROOMTRAL_BRAND.logoSrc
}

/**
 * Fail closed against Mojo production credentials on a demo deploy.
 */
export function validateDemoEnv(): { ok: true } | { ok: false; errors: string[] } {
  if (!isDemoMode()) return { ok: true }

  const errors: string[] = []
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().toLowerCase() ?? ''
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().toLowerCase() ?? ''

  if (appUrl.includes('mojo')) {
    errors.push('DEMO_MODE cannot use a Mojo NEXT_PUBLIC_APP_URL')
  }
  if (supabaseUrl.includes('mojo')) {
    errors.push('DEMO_MODE cannot use a Mojo Supabase project URL')
  }

  const keyed = [
    'NEXT_PUBLIC_SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
  ] as const
  for (const name of keyed) {
    if (process.env[name]?.trim()) {
      errors.push(`DEMO_MODE requires ${name} to be unset`)
    }
  }

  if (errors.length) return { ok: false, errors }
  return { ok: true }
}
