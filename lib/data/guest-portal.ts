import { tryCreateAdminClient } from '@/lib/supabase/admin'
import { getHotelGuestRules, type GuestRuleRow } from '@/lib/data/guest-rules'
import { getHotelLocalGuide, type LocalGuideRow } from '@/lib/data/local-guide'
import { loadGuestRequestHousekeepingTasks } from '@/lib/housekeeping/guest-task'
import { OCCUPYING_STATUSES } from '@/lib/reservations/lifecycle'
import { propertyImagePublicUrl } from '@/lib/properties/image-storage'
import { roomImagePublicUrl } from '@/lib/rooms/image-storage'
import { summarizeStayInvoices, stayInvoiceDisplayDates } from '@/lib/billing/stay-periods'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoGuestPortalContext, getDemoHotelGuestRequests } from '@/lib/demo/page-data'
import type { Guest } from '@/types'

export interface GuestPortalPropertyInfo {
  hotelId: string
  name: string
  address: string | null
  city: string | null
  region: string | null
  imageUrl: string | null
  roomImageUrl: string | null
  wifiSsid: string | null
  wifiPassword: string | null
  parking: string | null
  emergencyPhone: string | null
  checkOutTime: string
  welcome: string | null
}

export interface GuestPortalInvoice {
  id: string
  invoiceNumber: string | null
  totalAmount: number
  paymentStatus: string
  issuedAt: string | null
  paidAt: string | null
  periodLabel?: string | null
  periodStart?: string | null
  periodEnd?: string | null
}

export interface GuestPortalRequest {
  id: string
  requestType: 'housekeeping' | 'late_checkout' | 'extension' | 'self_checkout'
  note: string | null
  requestedDate?: string | null
  requestedTime?: string | null
  status: string
  createdAt: string
}

export interface GuestRequestPanelRow extends GuestPortalRequest {
  guestName: string
  roomNumber: string | null
  doNotDisturb: boolean
  reservationId: string | null
  housekeepingTaskId: string | null
  housekeepingTaskStatus: string | null
}

export interface GuestPortalContext {
  property: GuestPortalPropertyInfo
  rules: GuestRuleRow[]
  localGuide: LocalGuideRow[]
  invoices: GuestPortalInvoice[]
  requests: GuestPortalRequest[]
  hasFeedback: boolean
}

interface HotelPortalExtras {
  guest_portal_wifi_ssid: string | null
  guest_portal_wifi_password: string | null
  guest_portal_parking: string | null
  guest_portal_emergency_phone: string | null
  guest_portal_check_out_time: string | null
  guest_portal_welcome: string | null
}

/** Loads portal-specific hotel columns when migration 036 is applied; otherwise null. */
async function loadHotelPortalExtras(hotelId: string): Promise<HotelPortalExtras | null> {
  try {
    const admin = tryCreateAdminClient()
    if (!admin) return null

    const { data, error } = await admin
    .from('hotels')
    .select(
      'guest_portal_wifi_ssid, guest_portal_wifi_password, guest_portal_parking, guest_portal_emergency_phone, guest_portal_check_out_time, guest_portal_welcome',
    )
    .eq('id', hotelId)
    .maybeSingle()

  if (error || !data) return null
  return data as HotelPortalExtras
  } catch (err) {
    console.error('[guest-portal] loadHotelPortalExtras failed:', err)
    return null
  }
}

export async function loadGuestPortalContext(guest: Guest): Promise<GuestPortalContext | null> {
  {
    const demo = demoRead(() => getDemoGuestPortalContext())
    if (isDemoHit(demo)) return demo
  }
  try {
    const admin = tryCreateAdminClient()
    if (!admin) return null

    const { data: hotel, error: hotelError } = await admin
    .from('hotels')
    .select('id, name, address, city, region, profile_image_path')
    .eq('id', guest.hotel_id)
    .maybeSingle()

  if (hotelError || !hotel) return null

  let roomImageUrl: string | null = null
  if (guest.room_id) {
    const { data: room } = await admin
      .from('rooms')
      .select('profile_image_path')
      .eq('id', guest.room_id)
      .maybeSingle()
    roomImageUrl = roomImagePublicUrl(room?.profile_image_path)
  }

  const [rulesBundle, localGuide, portalExtras, invoicesRes, requestsRes, feedbackRes] =
    await Promise.all([
      getHotelGuestRules(guest.hotel_id),
      getHotelLocalGuide(guest.hotel_id),
      loadHotelPortalExtras(guest.hotel_id),
      admin
        .from('invoices')
        .select(
          'id, invoice_number, total_amount, payment_status, issued_at, paid_at, reservation_id, billing_period_start, billing_period_end, reservations(check_in, check_out)',
        )
        .eq('guest_id', guest.id)
        .order('issued_at', { ascending: false })
        .limit(10),
      admin
        .from('guest_requests')
        .select('id, request_type, note, requested_date, requested_time, status, created_at')
        .eq('guest_id', guest.id)
        .order('created_at', { ascending: false })
        .limit(20),
      admin
        .from('guest_feedback')
        .select('id')
        .eq('guest_id', guest.id)
        .limit(1),
    ])

  return {
    property: {
      hotelId: hotel.id,
      name: hotel.name,
      address: hotel.address,
      city: hotel.city,
      region: hotel.region,
      imageUrl: propertyImagePublicUrl(hotel.profile_image_path),
      roomImageUrl,
      wifiSsid: portalExtras?.guest_portal_wifi_ssid ?? null,
      wifiPassword: portalExtras?.guest_portal_wifi_password ?? null,
      parking: portalExtras?.guest_portal_parking ?? null,
      emergencyPhone: portalExtras?.guest_portal_emergency_phone ?? null,
      checkOutTime: portalExtras?.guest_portal_check_out_time ?? '11:00 AM',
      welcome: portalExtras?.guest_portal_welcome ?? null,
    },
    rules: rulesBundle?.rules ?? [],
    localGuide,
    invoices: mapGuestPortalStayInvoices(invoicesRes.data ?? []),
    requests: requestsRes.error
      ? []
      : (requestsRes.data ?? []).map((row) => ({
          id: row.id,
          requestType: row.request_type as GuestPortalRequest['requestType'],
          note: row.note,
          requestedDate: row.requested_date ?? null,
          requestedTime: row.requested_time ?? null,
          status: row.status,
          createdAt: row.created_at ?? new Date(0).toISOString(),
        })),
    hasFeedback: feedbackRes.error ? false : (feedbackRes.data?.length ?? 0) > 0,
  }
  } catch (err) {
    console.error('[guest-portal] loadGuestPortalContext failed:', err)
    return null
  }
}

export function mapGuestPortalStayInvoices(
  rows: Array<{
    id: string
    invoice_number: string | null
    total_amount: number | null
    payment_status: string | null
    issued_at: string | null
    paid_at: string | null
    reservation_id: string | null
    billing_period_start?: string | null
    billing_period_end?: string | null
    reservations?: { check_in: string; check_out: string } | { check_in: string; check_out: string }[] | null
  }>,
): GuestPortalInvoice[] {
  const reservationDates = new Map<string, { check_in: string; check_out: string }>()
  const byReservation = new Map<string, typeof rows>()
  const orphans: typeof rows = []

  for (const row of rows) {
    const nested = Array.isArray(row.reservations) ? row.reservations[0] : row.reservations
    if (row.reservation_id && nested?.check_in && nested.check_out) {
      reservationDates.set(row.reservation_id, {
        check_in: nested.check_in,
        check_out: nested.check_out,
      })
    }
    if (!row.reservation_id) {
      orphans.push(row)
      continue
    }
    const list = byReservation.get(row.reservation_id) ?? []
    list.push(row)
    byReservation.set(row.reservation_id, list)
  }

  const labeled: GuestPortalInvoice[] = []
  for (const [reservationId, invoiceRows] of byReservation) {
    const stay = reservationDates.get(reservationId)
    const summarized = summarizeStayInvoices(
      invoiceRows.map((row) => ({
        id: row.id,
        invoice_number: row.invoice_number,
        billing_period_start: row.billing_period_start ?? null,
        billing_period_end: row.billing_period_end ?? null,
        total_amount: row.total_amount,
        amount_paid: 0,
        payment_status: row.payment_status,
      })),
      stay?.check_in ?? invoiceRows[0]?.billing_period_start ?? '',
      stay?.check_out ?? invoiceRows[invoiceRows.length - 1]?.billing_period_end ?? '',
    )
    const byId = new Map(summarized.items.map((item) => [item.id, item]))
    for (const row of invoiceRows) {
      const item = byId.get(row.id)
      const dates = stayInvoiceDisplayDates(row, stay ?? null)
      labeled.push({
        id: row.id,
        invoiceNumber: row.invoice_number,
        totalAmount: Number(row.total_amount ?? 0),
        paymentStatus: row.payment_status ?? 'pending',
        issuedAt: row.issued_at,
        paidAt: row.paid_at,
        periodLabel: item?.label ?? null,
        periodStart: dates.checkIn,
        periodEnd: dates.checkOut,
      })
    }
  }

  for (const row of orphans) {
    labeled.push({
      id: row.id,
      invoiceNumber: row.invoice_number,
      totalAmount: Number(row.total_amount ?? 0),
      paymentStatus: row.payment_status ?? 'pending',
      issuedAt: row.issued_at,
      paidAt: row.paid_at,
    })
  }

  return labeled.sort((a, b) => {
    const aStart = a.periodStart ?? a.issuedAt ?? ''
    const bStart = b.periodStart ?? b.issuedAt ?? ''
    return aStart.localeCompare(bStart)
  })
}

export async function loadHotelGuestRequests(hotelId: string): Promise<GuestRequestPanelRow[]> {
  {
    const demo = demoRead(() => getDemoHotelGuestRequests())
    if (isDemoHit(demo)) return demo
  }
  try {
    const admin = tryCreateAdminClient()
    if (!admin) return []

    const { data, error } = await admin
    .from('guest_requests')
    .select(
      'id, guest_id, request_type, note, requested_date, requested_time, status, created_at, guests(name, do_not_disturb), rooms(number)',
    )
    .eq('hotel_id', hotelId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (error) return []

  const housekeepingTasks = await loadGuestRequestHousekeepingTasks(admin, hotelId)

  const guestIds = Array.from(
    new Set((data ?? []).map((row) => row.guest_id).filter((guestId): guestId is string => Boolean(guestId))),
  )

  const reservationIdsByGuest = new Map<string, string>()
  if (guestIds.length > 0) {
    const { data: activeReservations } = await admin
      .from('reservations')
      .select('id, guest_id, status')
      .eq('hotel_id', hotelId)
      .in('guest_id', guestIds)
      .in('status', [...OCCUPYING_STATUSES])

    for (const reservation of activeReservations ?? []) {
      if (!reservation.guest_id || reservationIdsByGuest.has(reservation.guest_id)) continue
      reservationIdsByGuest.set(reservation.guest_id, reservation.id)
    }
  }

  return (data ?? []).map((row) => {
    const guestRow =
      row.guests && typeof row.guests === 'object' && 'name' in row.guests
        ? (row.guests as { name: string; do_not_disturb?: boolean | null })
        : null
    const guest = guestRow?.name ?? 'Guest'
    const room =
      row.rooms && typeof row.rooms === 'object' && 'number' in row.rooms
        ? (row.rooms as { number: string }).number
        : null
    const hkTask =
      row.request_type === 'housekeeping' ? (housekeepingTasks.get(row.id) ?? null) : null
    return {
      id: row.id,
      requestType: row.request_type as GuestPortalRequest['requestType'],
      note: row.note,
      requestedDate: row.requested_date ?? null,
      requestedTime: row.requested_time ?? null,
      status: row.status,
      createdAt: row.created_at ?? new Date(0).toISOString(),
      guestName: guest,
      roomNumber: room,
      doNotDisturb: Boolean(guestRow?.do_not_disturb),
      reservationId: reservationIdsByGuest.get(row.guest_id) ?? null,
      housekeepingTaskId: hkTask?.id ?? null,
      housekeepingTaskStatus: hkTask?.status ?? null,
    }
  })
  } catch (err) {
    console.error('[guest-portal] loadHotelGuestRequests failed:', err)
    return []
  }
}
