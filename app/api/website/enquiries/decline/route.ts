import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { API_RATE_LIMITS, assertRateLimit, ipRateKey, requestClientIp } from '@/lib/rate-limit'
import { authorizeWebsiteSync } from '@/lib/website/authorize'
import { declineWebsiteEnquiry } from '@/lib/website/ingest-enquiry'
import { websiteSyncPublicError } from '@/lib/website/http-error'

const schema = z.object({ enquiryId: z.string().uuid() })

export async function POST(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeWebsiteSync(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await assertRateLimit(
    ipRateKey('website-decline', requestClientIp(request)),
    API_RATE_LIMITS.websiteDecline,
    'Too many decline requests. Try again shortly.',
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

  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid enquiry id.' }, { status: 400 })
  }

  const result = await declineWebsiteEnquiry(createAdminClient(), parsed.data.enquiryId)
  if (!result.ok) {
    const status = result.code === 'NOT_FOUND' ? 404 : 422
    return NextResponse.json(
      { error: websiteSyncPublicError(result.code, result.error), code: result.code },
      { status },
    )
  }

  return NextResponse.json({
    ok: true,
    reservationId: result.reservationId,
    status: result.reservationStatus ?? 'cancelled',
    inventoryClear: result.inventoryClear === true,
    reused: result.reused,
  })
}
