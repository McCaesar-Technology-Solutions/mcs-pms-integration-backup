import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/admin'
import { API_RATE_LIMITS, assertRateLimit, ipRateKey, requestClientIp } from '@/lib/rate-limit'
import { authorizeWebsiteSync } from '@/lib/website/authorize'
import { readWebsiteEnquiryState, reservationExplainsListing } from '@/lib/website/ingest-enquiry'
import { websiteSyncPublicError } from '@/lib/website/http-error'

const schema = z.object({
  enquiryId: z.string().uuid(),
  propertyId: z.string().uuid().optional(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
})

/**
 * Read-only reservation status for a website enquiry id.
 * Confirm is not used here because confirm moves a provisional hold to confirmed.
 */
export async function POST(request: Request) {
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return NextResponse.json(demoBlocked.body, { status: demoBlocked.status })
  if (!authorizeWebsiteSync(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const limited = await assertRateLimit(
    ipRateKey('website-status', requestClientIp(request)),
    API_RATE_LIMITS.websiteConfirm,
    'Too many status requests. Try again shortly.',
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

  const admin = createAdminClient()
  const result = await readWebsiteEnquiryState(admin, parsed.data.enquiryId)
  if (!result.ok) {
    const status = result.code === 'INVALID' ? 400 : 422
    return NextResponse.json(
      { error: websiteSyncPublicError(result.code, result.error), code: result.code },
      { status },
    )
  }

  if (!result.found) {
    return NextResponse.json({ ok: true, found: false, code: 'NOT_FOUND', explainsListing: false })
  }

  let explainsListing = false
  if (parsed.data.propertyId && parsed.data.checkIn && parsed.data.checkOut) {
    const [{ data: map }, { data: room }] = await Promise.all([
      admin
        .from('website_listing_maps')
        .select('hotel_id, room_id, room_category_id, is_active')
        .eq('website_property_id', parsed.data.propertyId)
        .maybeSingle(),
      result.roomId
        ? admin.from('rooms').select('id, category_id, hotel_id').eq('id', result.roomId).maybeSingle()
        : Promise.resolve({ data: null }),
    ])
    explainsListing = reservationExplainsListing({
      status: result.status,
      checkIn: result.checkIn,
      checkOut: result.checkOut,
      stayCheckIn: parsed.data.checkIn,
      stayCheckOut: parsed.data.checkOut,
      hotelId: result.hotelId,
      mapHotelId: map?.hotel_id ?? '',
      roomId: result.roomId || null,
      roomCategoryId: room?.category_id ?? null,
      mappedRoomId: map?.room_id ?? null,
      mappedCategoryId: map?.room_category_id ?? null,
      mapActive: Boolean(map?.is_active),
    })
  }

  return NextResponse.json({
    ok: true,
    found: true,
    reservationId: result.reservationId,
    status: result.status,
    checkIn: result.checkIn,
    checkOut: result.checkOut,
    inventoryClear: result.inventoryClear,
    explainsListing,
  })
}
