import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { createAdminClient } from '@/lib/supabase/admin'
import { API_RATE_LIMITS, assertRateLimit, ipRateKey, requestClientIp } from '@/lib/rate-limit'
import { authorizeWebsiteSync } from '@/lib/website/authorize'
import { quoteWebsiteStay } from '@/lib/website/quote-stay'

export async function POST(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeWebsiteSync(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await assertRateLimit(
    ipRateKey('website-quote', requestClientIp(request)),
    API_RATE_LIMITS.websiteConfirm,
    'Too many quote requests. Try again shortly.',
  )
  if (limited) {
    return NextResponse.json({ error: limited }, { status: 429 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const result = await quoteWebsiteStay(createAdminClient(), body)
  if (!result.ok) {
    const status =
      result.code === 'UNMAPPED'
        ? 409
        : result.code === 'UNCONFIGURED'
          ? 503
          : result.code === 'INVALID' ||
              result.code === 'INVALID_DATES' ||
              result.code === 'INVALID_ANNUAL_DATES' ||
              result.code === 'QUANTITY_UNSUPPORTED'
            ? 400
            : 422
    return NextResponse.json({ error: result.error, code: result.code }, { status })
  }

  return NextResponse.json({ ok: true, quote: result.quote, inventoryHeld: false })
}
