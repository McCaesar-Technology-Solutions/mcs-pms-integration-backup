import { NextResponse } from 'next/server'
import { demoHttpBlocked } from '@/lib/demo/command'
import { createAdminClient } from '@/lib/supabase/admin'
import { buildAvailabilityIcs, ICAL_EXPORT_STATUSES } from '@/lib/ical/export'
import { addDaysISO, hotelTodayISO, normalizeHotelTimezone } from '@/lib/hotel-time'
import { roomStatusBlocksAssignment } from '@/lib/rooms/sellable'
import {
  API_RATE_LIMITS,
  assertRateLimit,
  hashedTokenRateKey,
  ipRateKey,
  requestClientIp,
} from '@/lib/rate-limit'

export const runtime = 'nodejs'

function normalizeToken(raw: string): string {
  return raw.replace(/\.ics$/i, '').trim()
}

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token: rawToken } = await context.params
  const demoBlocked = demoHttpBlocked()
  if (demoBlocked) return new NextResponse('Not found', { status: 404 })
  const token = normalizeToken(rawToken)
  if (!token || token.length < 16 || token.length > 128) {
    return new NextResponse('Not found', { status: 404 })
  }

  const ip = requestClientIp(request)
  const ipLimited = await assertRateLimit(
    ipRateKey('ical-export', ip),
    API_RATE_LIMITS.icalExportIp,
    'Too many calendar requests. Try again shortly.',
  )
  if (ipLimited) {
    return new NextResponse(ipLimited, { status: 429 })
  }
  const tokenLimited = await assertRateLimit(
    hashedTokenRateKey('ical-export', token),
    API_RATE_LIMITS.icalExportToken,
    'Too many calendar requests. Try again shortly.',
  )
  if (tokenLimited) {
    return new NextResponse(tokenLimited, { status: 429 })
  }

  const admin = createAdminClient()
  const { data: feed } = await admin
    .from('channel_ical_feeds')
    .select('id, hotel_id, room_id, name, direction, is_active')
    .eq('export_token', token)
    .eq('direction', 'export')
    .eq('is_active', true)
    .maybeSingle()

  if (!feed?.room_id) {
    return new NextResponse('Not found', { status: 404 })
  }

  const [{ data: hotel }, { data: room }, { data: importFeed }] = await Promise.all([
    admin.from('hotels').select('name, timezone').eq('id', feed.hotel_id).maybeSingle(),
    admin.from('rooms').select('number, status').eq('id', feed.room_id).maybeSingle(),
    admin
      .from('channel_ical_feeds')
      .select('id')
      .eq('hotel_id', feed.hotel_id)
      .eq('room_id', feed.room_id)
      .eq('direction', 'import')
      .eq('is_active', true)
      .maybeSingle(),
  ])

  const tz = normalizeHotelTimezone(hotel?.timezone)
  const today = hotelTodayISO(tz)

  const { data: reservations } = await admin
    .from('reservations')
    .select('id, guest_name, check_in, check_out, status, channel, ical_uid, ical_feed_id')
    .eq('hotel_id', feed.hotel_id)
    .eq('room_id', feed.room_id)
    .in('status', [...ICAL_EXPORT_STATUSES])
    .gte('check_out', today)

  const calendarName =
    feed.name ||
    `${hotel?.name ?? 'MOJO'} · Room ${room?.number ?? ''}`.trim()

  const ics = buildAvailabilityIcs({
    calendarName,
    reservations: reservations ?? [],
    excludeImportFeedId: importFeed?.id ?? null,
    blocks: roomStatusBlocksAssignment(room?.status)
      ? [{ id: feed.room_id, checkIn: today, checkOut: addDaysISO(today, 2) }]
      : [],
  })

  return new NextResponse(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="mojo-${token.slice(0, 8)}.ics"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
