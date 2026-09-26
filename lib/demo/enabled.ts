/**
 * DEMO_MODE — fixture-backed role playground for investor / sales demos.
 * Must never run against a live Mojo production database.
 */

export function isDemoMode(): boolean {
  return process.env.DEMO_MODE?.trim().toLowerCase() === 'true'
}

/** Display name for the demo product (not Mojo). */
export function getDemoProductName(): string {
  return process.env.DEMO_PRODUCT_NAME?.trim() || 'Roomstral'
}

export function getDemoProductTagline(): string {
  return process.env.DEMO_PRODUCT_TAGLINE?.trim() || 'Property management for hospitality'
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

  if (errors.length) return { ok: false, errors }
  return { ok: true }
}
