import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { findAvailableRooms, roomHasClash } from '@/lib/data/occupancy'
import { roomStatusBlocksAssignment } from '@/lib/rooms/sellable'
import { getCategoryRates, getRoomRates } from '@/lib/pricing/room-rates'
import {
  ALLOCATION_CONFLICT_RETRY_LIMIT,
  assertWebsiteEnquiryQuantity,
  roomsAfterConflict,
  selectMappedRoom,
  type MappedRoomCandidate,
} from '@/lib/website/allocate-website-enquiry'
import {
  parseAcceptedWebsiteStayQuote,
  resolveWebsiteEnquiryStayPricing,
} from '@/lib/website/accepted-stay-quote'
import { addDaysISO, hotelTodayISO, normalizeHotelTimezone } from '@/lib/hotel-time'
import { canUpdateReservationFields, noShowHoldBlocksOccupancy } from '@/lib/reservations/lifecycle'
import { transitionReservation } from '@/lib/reservations/state-machine'
import { writeAuditLog } from '@/lib/audit/log'
import { runNotifyTask } from '@/lib/notifications/notify-task'

export { selectMappedRoom, type MappedRoomCandidate } from '@/lib/website/allocate-website-enquiry'

const enquiryIngestSchema = z.object({
  enquiryId: z.string().uuid(),
  propertyId: z.string().uuid(),
  checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  guests: z.number().int().min(1).max(20),
  quantity: z.number().int().min(1).max(20).optional(),
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  phone: z.string().trim().min(7).max(40),
  notes: z.string().trim().max(2000).optional().nullable(),
  /** Signed PMS stay quote accepted on the website. Optional for legacy callers. */
  acceptedQuote: z.unknown().optional(),
})

export type WebsiteEnquiryIngestInput = z.infer<typeof enquiryIngestSchema>

export type WebsiteEnquiryIngestResult =
  | {
      ok: true
      reservationId: string
      hotelId: string
      roomId: string
      status: 'inquiry' | 'provisional' | 'confirmed'
      reused: boolean
      inventoryClear?: boolean
      reservationStatus?: string
    }
  | { ok: false; error: string; code: string }

type Admin = SupabaseClient

export function parseWebsiteEnquiryIngest(input: unknown) {
  return enquiryIngestSchema.safeParse(input)
}

export async function ingestWebsiteEnquiry(
  admin: Admin,
  raw: unknown,
): Promise<WebsiteEnquiryIngestResult> {
  const parsed = enquiryIngestSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid enquiry.',
      code: 'INVALID',
    }
  }
  const input = parsed.data
  if (input.checkOut <= input.checkIn) {
    return { ok: false, error: 'Check-out must be after check-in.', code: 'INVALID_DATES' }
  }
  const quantity = assertWebsiteEnquiryQuantity(input.quantity)
  if (!quantity.ok) return quantity

  const { data: existing } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status')
    .eq('website_enquiry_id', input.enquiryId)
    .maybeSingle()

  if (existing) {
    return reusedEnquiryResult(existing)
  }

  const map = await loadListingMap(admin, { websitePropertyId: input.propertyId })
  if (!map.ok) return map

  const category = await loadMappedCategory(admin, map.hotelId, map.roomCategoryId)
  if (!category.ok) return category

  const guestId = await findOrCreateWebsiteGuest(admin, {
    hotelId: map.hotelId,
    name: input.fullName,
    email: input.email,
    phone: input.phone,
  })
  if (!guestId.ok) return guestId

  const categoryRates = map.roomCategoryId
    ? await getCategoryRates(admin, map.roomCategoryId)
    : map.mappedRoomId
      ? await getRoomRates(admin, map.mappedRoomId)
      : { nightlyRate: 0, weeklyRate: 0, monthlyRate: 0, annualRate: 0 }
  const acceptedQuote = parseAcceptedWebsiteStayQuote(input.acceptedQuote)
  if (input.acceptedQuote != null && !acceptedQuote) {
    return { ok: false, error: 'Invalid accepted stay quote.', code: 'INVALID_QUOTE' }
  }
  const priced = resolveWebsiteEnquiryStayPricing({
    propertyId: input.propertyId,
    hotelId: map.hotelId,
    categoryId: map.roomCategoryId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    quantity: quantity.quantity,
    categoryRates,
    acceptedQuote,
  })
  if (!priced.ok) return priced

  const insertRow = {
    hotel_id: map.hotelId,
    room_id: null,
    guest_id: guestId.guestId,
    guest_name: input.fullName,
    check_in: input.checkIn,
    check_out: input.checkOut,
    status: 'inquiry' as const,
    channel: 'direct' as const,
    rate_type: priced.rateType,
    nightly_rate: priced.nightlyRate,
    weekly_rate: priced.weeklyRate,
    monthly_rate: priced.monthlyRate,
    annual_rate: priced.annualRate,
    total_amount: priced.totalAmount,
    payment_status: 'unpaid' as const,
    amount_paid: 0,
    deposit_amount: 0,
    website_enquiry_id: input.enquiryId,
    website_property_id: input.propertyId,
    created_by: null,
  }

  let { data: row, error } = await admin.from('reservations').insert(insertRow).select('id').single()

  if (error && /website_property_id/i.test(error.message)) {
    const { website_property_id: _omit, ...withoutProperty } = insertRow
    void _omit
    ;({ data: row, error } = await admin.from('reservations').insert(withoutProperty).select('id').single())
  }

  if (error || !row) {
    if (error?.code === '23505') {
      const { data: raced } = await admin
        .from('reservations')
        .select('id, hotel_id, room_id, status')
        .eq('website_enquiry_id', input.enquiryId)
        .maybeSingle()
      if (raced) return reusedEnquiryResult(raced)
    }
    return { ok: false, error: error?.message ?? 'Could not create reservation.', code: 'INSERT_FAILED' }
  }

  void writeAuditLog({
    hotelId: map.hotelId,
    actorId: null,
    actorName: 'Website',
    entityType: 'reservation',
    entityId: row.id,
    action: 'website_enquiry',
    summary: `Website request: ${input.fullName} (${input.checkIn} → ${input.checkOut})`,
    details: {
      enquiryId: input.enquiryId,
      propertyId: input.propertyId,
      quantity: quantity.quantity,
      allocated: false,
    },
  })

  void import('@/lib/notifications/stays').then(({ notifyManagersNewReservation }) => {
    runNotifyTask(
      notifyManagersNewReservation({
        hotelId: map.hotelId,
        reservationId: row.id,
        guestName: input.fullName,
        roomNumber: null,
        checkIn: input.checkIn,
        checkOut: input.checkOut,
        channel: 'website',
      }),
      { templateKey: 'reservation_new_manager', hotelId: map.hotelId },
    )
  })

  return {
    ok: true,
    reservationId: row.id,
    hotelId: map.hotelId,
    roomId: '',
    status: 'inquiry',
    reused: false,
  }
}

export async function confirmWebsiteEnquiry(
  admin: Admin,
  enquiryId: string,
): Promise<WebsiteEnquiryIngestResult> {
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status, check_in, check_out, website_property_id')
    .eq('website_enquiry_id', enquiryId)
    .maybeSingle()

  if (!reservation) {
    return { ok: false, error: 'No PMS reservation for this enquiry.', code: 'NOT_FOUND' }
  }

  if (reservation.status === 'confirmed' || reservation.status === 'pre_arrival') {
    return reusedEnquiryResult(reservation)
  }

  if (reservation.status === 'inquiry') {
    return allocateAndConfirmInquiry(admin, enquiryId, reservation)
  }

  if (reservation.status !== 'provisional') {
    return {
      ok: false,
      error: `Cannot confirm a stay that is ${reservation.status}.`,
      code: 'INVALID_STATUS',
    }
  }

  const confirmed = await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: 'confirmed',
    actorRole: 'system',
    bypassRoleCheck: true,
    eventType: 'direct_confirmed',
    payload: { source: 'website_approve' },
  })

  if (!confirmed.success) {
    if (confirmed.code === 'CONCURRENT_MODIFICATION') {
      return confirmWebsiteEnquiry(admin, enquiryId)
    }
    if (confirmed.code === 'ROOM_CONFLICT') {
      return { ok: false, error: 'Those dates are no longer available.', code: 'ROOM_UNAVAILABLE' }
    }
    return { ok: false, error: confirmed.error ?? 'Could not confirm reservation.', code: 'TRANSITION_FAILED' }
  }

  void writeAuditLog({
    hotelId: reservation.hotel_id,
    actorId: null,
    actorName: 'Website',
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'website_confirmed',
    summary: `Website enquiry approved → confirmed stay`,
    details: { enquiryId, roomId: reservation.room_id },
  })

  return {
    ok: true,
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    roomId: reservation.room_id ?? '',
    status: 'confirmed',
    reused: false,
  }
}

export async function declineWebsiteEnquiry(
  admin: Admin,
  enquiryId: string,
): Promise<WebsiteEnquiryIngestResult> {
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status, room_held_until, guest_name')
    .eq('website_enquiry_id', enquiryId)
    .maybeSingle()

  if (!reservation) {
    return { ok: false, error: 'No PMS reservation for this enquiry.', code: 'NOT_FOUND' }
  }

  if (reservation.status === 'cancelled' || reservation.status === 'released') {
    return {
      ok: true,
      reservationId: reservation.id,
      hotelId: reservation.hotel_id,
      roomId: reservation.room_id ?? '',
      status: 'provisional',
      reused: true,
      inventoryClear: true,
      reservationStatus: reservation.status,
    }
  }

  if (reservation.status === 'no_show') {
    const today = await hotelBusinessDate(admin, reservation.hotel_id)
    if (noShowHoldBlocksOccupancy(reservation.room_held_until, today)) {
      const released = await releaseNoShowHoldForWebsiteCancel(admin, reservation, enquiryId)
      if (!released.ok) return released
      const { data: after, error: readError } = await admin
        .from('reservations')
        .select('status, room_held_until')
        .eq('id', reservation.id)
        .maybeSingle()
      if (readError || !after || !reservationInventoryClear(after.status, after.room_held_until, today)) {
        return {
          ok: false,
          error: 'The no-show room hold could not be verified as released.',
          code: 'HOLD_NOT_VERIFIED',
        }
      }
      return {
        ok: true,
        reservationId: reservation.id,
        hotelId: reservation.hotel_id,
        roomId: reservation.room_id ?? '',
        status: 'provisional',
        reused: false,
        inventoryClear: true,
        reservationStatus: 'no_show',
      }
    }
    return {
      ok: true,
      reservationId: reservation.id,
      hotelId: reservation.hotel_id,
      roomId: reservation.room_id ?? '',
      status: 'provisional',
      reused: true,
      inventoryClear: true,
      reservationStatus: 'no_show',
    }
  }

  if (reservation.status !== 'provisional' && reservation.status !== 'inquiry') {
    return {
      ok: false,
      error: `Cannot decline a stay that is ${reservation.status}. Handle it on the front desk.`,
      code: 'INVALID_STATUS',
    }
  }

  const cancelled = await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: 'cancelled',
    actorRole: 'system',
    bypassRoleCheck: true,
    payload: { source: 'website_decline' },
  })

  if (!cancelled.success) {
    return { ok: false, error: cancelled.error ?? 'Could not release the hold.', code: 'TRANSITION_FAILED' }
  }

  void writeAuditLog({
    hotelId: reservation.hotel_id,
    actorId: null,
    actorName: 'Website',
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'website_declined',
    summary: 'Website enquiry declined — hold released',
    details: { enquiryId },
  })

  return {
    ok: true,
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    roomId: reservation.room_id ?? '',
    status: 'provisional',
    reused: false,
    inventoryClear: true,
    reservationStatus: 'cancelled',
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Same reservation, dates only. In-house stays are not rescheduled. Identical dates are a retry. */
export function websiteDateChangePlan(input: {
  status: string
  currentCheckIn: string
  currentCheckOut: string
  nextCheckIn: string
  nextCheckOut: string
}): 'invalid' | 'unchanged' | 'blocked' | 'apply' {
  if (!ISO_DATE.test(input.nextCheckIn) || !ISO_DATE.test(input.nextCheckOut)) return 'invalid'
  if (input.nextCheckOut <= input.nextCheckIn) return 'invalid'
  if (input.currentCheckIn === input.nextCheckIn && input.currentCheckOut === input.nextCheckOut) {
    return 'unchanged'
  }
  if (!canUpdateReservationFields(input.status)) return 'blocked'
  return 'apply'
}

/**
 * Move the existing website reservation's dates. Does not create a reservation,
 * change status, or reprice. Availability is the PMS room clash and sellability check.
 */
export async function rescheduleWebsiteReservation(
  admin: Admin,
  enquiryId: string,
  checkIn: string,
  checkOut: string,
): Promise<WebsiteEnquiryIngestResult> {
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status, check_in, check_out, guest_name')
    .eq('website_enquiry_id', enquiryId)
    .maybeSingle()
  if (!reservation) {
    return { ok: false, error: 'No PMS reservation for this enquiry.', code: 'NOT_FOUND' }
  }

  const plan = websiteDateChangePlan({
    status: reservation.status,
    currentCheckIn: reservation.check_in,
    currentCheckOut: reservation.check_out,
    nextCheckIn: checkIn,
    nextCheckOut: checkOut,
  })
  if (plan === 'invalid') {
    return { ok: false, error: 'Check-out must be after check-in.', code: 'INVALID_DATES' }
  }
  if (plan === 'blocked') {
    return {
      ok: false,
      error: `A stay that is ${reservation.status} cannot be rescheduled from the website.`,
      code: 'INVALID_STATUS',
    }
  }
  if (plan === 'apply') {
    if (reservation.room_id) {
      const { data: room } = await admin
        .from('rooms')
        .select('id, status')
        .eq('id', reservation.room_id)
        .eq('hotel_id', reservation.hotel_id)
        .maybeSingle()
      if (!room || roomStatusBlocksAssignment(room.status)) {
        return { ok: false, error: 'The room cannot be sold for those dates.', code: 'ROOM_UNAVAILABLE' }
      }
      const clash = await roomHasClash(
        admin,
        reservation.hotel_id,
        reservation.room_id,
        checkIn,
        checkOut,
        { excludeReservationId: reservation.id },
      )
      if (clash) {
        return { ok: false, error: 'That room is already occupied for these dates.', code: 'ROOM_UNAVAILABLE' }
      }
    }
    const { error } = await admin
      .from('reservations')
      .update({ check_in: checkIn, check_out: checkOut })
      .eq('id', reservation.id)
      .eq('hotel_id', reservation.hotel_id)
      .eq('status', reservation.status)
    if (error) return { ok: false, error: error.message, code: 'DATE_UPDATE_FAILED' }

    void writeAuditLog({
      hotelId: reservation.hotel_id,
      actorId: null,
      actorName: 'Website',
      entityType: 'reservation',
      entityId: reservation.id,
      action: 'website_booking_dates',
      summary: `${reservation.guest_name ?? 'Guest'}: dates ${reservation.check_in}–${reservation.check_out} → ${checkIn}–${checkOut}`,
      details: { enquiryId, checkIn, checkOut },
    })
  }

  const { data: after, error: readError } = await admin
    .from('reservations')
    .select('check_in, check_out, status')
    .eq('id', reservation.id)
    .maybeSingle()
  if (
    readError ||
    !after ||
    after.check_in !== checkIn ||
    after.check_out !== checkOut ||
    after.status !== reservation.status
  ) {
    return { ok: false, error: 'The reservation dates could not be verified.', code: 'DATES_NOT_VERIFIED' }
  }

  void import('@/lib/website/push-occupancy').then(({ scheduleWebsiteOccupancyPush }) => {
    scheduleWebsiteOccupancyPush(reservation.hotel_id)
  })

  return {
    ok: true,
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    roomId: reservation.room_id ?? '',
    status: 'provisional',
    reused: plan === 'unchanged',
    inventoryClear: true,
    reservationStatus: reservation.status,
  }
}

const LISTING_CONFIRMED_STATUSES = new Set(['confirmed', 'pre_arrival'])

/**
 * True only when this reservation is the confirmed stay for the listing.
 * Date overlap is not enough. The room must be the mapped room, or in the
 * mapped category, or any room in the hotel for a legacy map with neither.
 */
export function reservationExplainsListing(input: {
  status: string
  checkIn: string
  checkOut: string
  stayCheckIn: string
  stayCheckOut: string
  hotelId: string
  mapHotelId: string
  roomId: string | null
  roomCategoryId: string | null
  mappedRoomId: string | null
  mappedCategoryId: string | null
  mapActive: boolean
}): boolean {
  if (!input.mapActive || input.hotelId !== input.mapHotelId) return false
  if (!LISTING_CONFIRMED_STATUSES.has(input.status)) return false
  if (input.checkIn !== input.stayCheckIn || input.checkOut !== input.stayCheckOut) return false
  if (!input.roomId) return false
  if (input.mappedRoomId) return input.roomId === input.mappedRoomId
  if (input.mappedCategoryId) return input.roomCategoryId === input.mappedCategoryId
  return true
}

/**
 * Read the reservation created for a website enquiry. Does not change status.
 * Callers use this before decline so a confirmed stay is not inferred from
 * a missing website marker.
 */
export async function readWebsiteEnquiryState(
  admin: Admin,
  enquiryId: string,
): Promise<
  | { ok: true; found: false }
  | {
      ok: true
      found: true
      reservationId: string
      hotelId: string
      roomId: string
      status: string
      checkIn: string
      checkOut: string
      inventoryClear: boolean
    }
  | { ok: false; error: string; code: string }
> {
  if (!z.string().uuid().safeParse(enquiryId).success) {
    return { ok: false, error: 'Invalid enquiry id.', code: 'INVALID' }
  }

  const { data, error } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status, check_in, check_out, room_held_until')
    .eq('website_enquiry_id', enquiryId)
    .maybeSingle()

  if (error) {
    return { ok: false, error: error.message, code: 'READ_FAILED' }
  }
  if (!data) return { ok: true, found: false }
  return {
    ok: true,
    found: true,
    reservationId: data.id,
    hotelId: data.hotel_id,
    roomId: data.room_id ?? '',
    status: data.status,
    checkIn: data.check_in,
    checkOut: data.check_out,
    inventoryClear: reservationInventoryClear(
      data.status,
      data.room_held_until,
      await hotelBusinessDate(admin, data.hotel_id),
    ),
  }
}

async function hotelBusinessDate(admin: Admin, hotelId: string): Promise<string> {
  const { data } = await admin.from('hotels').select('timezone').eq('id', hotelId).maybeSingle()
  return hotelTodayISO(normalizeHotelTimezone(data?.timezone))
}

export function reservationInventoryClear(
  status: string,
  roomHeldUntil: string | null | undefined,
  today: string,
): boolean {
  if (status === 'cancelled' || status === 'released') return true
  if (status === 'no_show') return !noShowHoldBlocksOccupancy(roomHeldUntil, today)
  return false
}

const WEBSITE_CANCEL_CLEAR = new Set(['cancelled', 'released'])
const WEBSITE_CANCEL_ALLOWED = new Set(['inquiry', 'provisional', 'confirmed', 'pre_arrival'])

/**
 * Enquiry decline stays limited to inquiry and provisional.
 * Booking cancel may cancel a confirmed stay or release an active no-show hold.
 * A no-show is clear only when room_held_until no longer blocks occupancy.
 */
export function websiteReservationCancelKind(
  status: string,
  roomHeldUntil?: string | null,
  today?: string,
): 'already_clear' | 'cancel' | 'release_hold' | 'blocked' {
  if (status === 'no_show') {
    if (!today) return roomHeldUntil ? 'blocked' : 'already_clear'
    return noShowHoldBlocksOccupancy(roomHeldUntil, today) ? 'release_hold' : 'already_clear'
  }
  if (WEBSITE_CANCEL_CLEAR.has(status)) return 'already_clear'
  if (WEBSITE_CANCEL_ALLOWED.has(status)) return 'cancel'
  return 'blocked'
}

/**
 * Cancel the PMS reservation for a website booking. Does not delete the row.
 * Confirmed and pre-arrival stays can move to cancelled. Checked-in stays cannot.
 * A second call sees cancelled and returns the same reservation.
 */
export async function cancelWebsiteReservation(
  admin: Admin,
  enquiryId: string,
): Promise<WebsiteEnquiryIngestResult> {
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, room_id, status, room_held_until, guest_name')
    .eq('website_enquiry_id', enquiryId)
    .maybeSingle()

  if (!reservation) {
    return { ok: false, error: 'No PMS reservation for this enquiry.', code: 'NOT_FOUND' }
  }

  const today = await hotelBusinessDate(admin, reservation.hotel_id)
  const kind = websiteReservationCancelKind(reservation.status, reservation.room_held_until, today)
  if (kind === 'release_hold') {
    const released = await releaseNoShowHoldForWebsiteCancel(admin, reservation, enquiryId)
    if (!released.ok) return released
    const { data: after, error: readError } = await admin
      .from('reservations')
      .select('status, room_held_until')
      .eq('id', reservation.id)
      .maybeSingle()
    if (readError || !after || !reservationInventoryClear(after.status, after.room_held_until, today)) {
      return {
        ok: false,
        error: 'The no-show room hold could not be verified as released.',
        code: 'HOLD_NOT_VERIFIED',
      }
    }
    return {
      ok: true,
      reservationId: reservation.id,
      hotelId: reservation.hotel_id,
      roomId: reservation.room_id ?? '',
      status: 'provisional',
      reused: false,
      inventoryClear: true,
      reservationStatus: 'no_show',
    }
  }
  if (kind === 'already_clear') {
    return {
      ok: true,
      reservationId: reservation.id,
      hotelId: reservation.hotel_id,
      roomId: reservation.room_id ?? '',
      status: 'provisional',
      reused: true,
      inventoryClear: true,
      reservationStatus: reservation.status,
    }
  }
  if (kind === 'blocked') {
    return {
      ok: false,
      error: `Cannot cancel a stay that is ${reservation.status}. Handle it on the front desk.`,
      code: 'INVALID_STATUS',
    }
  }

  const cancelled = await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: 'cancelled',
    actorRole: 'system',
    bypassRoleCheck: true,
    payload: { source: 'website_booking_cancel' },
  })

  if (!cancelled.success) {
    return {
      ok: false,
      error: cancelled.error ?? 'Could not cancel the reservation.',
      code: cancelled.code === 'ROOM_CONFLICT' ? 'INVALID_STATUS' : 'TRANSITION_FAILED',
    }
  }

  void writeAuditLog({
    hotelId: reservation.hotel_id,
    actorId: null,
    actorName: 'Website',
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'website_booking_cancelled',
    summary: 'Website booking cancelled — reservation cancelled',
    details: { enquiryId },
  })

  return {
    ok: true,
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    roomId: reservation.room_id ?? '',
    status: 'provisional',
    reused: false,
    inventoryClear: true,
    reservationStatus: 'cancelled',
  }
}

async function releaseNoShowHoldForWebsiteCancel(
  admin: Admin,
  reservation: {
    id: string
    hotel_id: string
    room_id: string | null
    guest_name: string | null
  },
  enquiryId: string,
): Promise<WebsiteEnquiryIngestResult> {
  const { error } = await admin
    .from('reservations')
    .update({ room_held_until: null })
    .eq('id', reservation.id)
    .eq('hotel_id', reservation.hotel_id)
    .eq('status', 'no_show')
  if (error) {
    return { ok: false, error: error.message, code: 'HOLD_RELEASE_FAILED' }
  }

  if (reservation.room_id) {
    const { data: hotelRow } = await admin
      .from('hotels')
      .select('timezone')
      .eq('id', reservation.hotel_id)
      .maybeSingle()
    const tz = normalizeHotelTimezone(hotelRow?.timezone)
    const hotelToday = hotelTodayISO(tz)
    const stillBlocked = await roomHasClash(
      admin,
      reservation.hotel_id,
      reservation.room_id,
      hotelToday,
      addDaysISO(hotelToday, 1),
      { excludeReservationId: reservation.id },
    )
    if (!stillBlocked) {
      await admin
        .from('rooms')
        .update({ status: 'available', updated_by: null })
        .eq('id', reservation.room_id)
        .eq('hotel_id', reservation.hotel_id)
    }
  }

  void writeAuditLog({
    hotelId: reservation.hotel_id,
    actorId: null,
    actorName: 'Website',
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'no_show_room_released',
    summary: `${reservation.guest_name ?? 'Guest'}: no-show room hold released by website cancellation`,
    details: { enquiryId },
  })

  void import('@/lib/website/push-occupancy').then(({ scheduleWebsiteOccupancyPush }) => {
    scheduleWebsiteOccupancyPush(reservation.hotel_id)
  })

  return {
    ok: true,
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    roomId: reservation.room_id ?? '',
    status: 'provisional',
    reused: false,
    inventoryClear: true,
    reservationStatus: 'no_show',
  }
}

function reusedEnquiryResult(row: {
  id: string
  hotel_id: string
  room_id: string | null
  status: string
}): Extract<WebsiteEnquiryIngestResult, { ok: true }> {
  const status =
    row.status === 'confirmed' || row.status === 'pre_arrival'
      ? 'confirmed'
      : row.status === 'inquiry'
        ? 'inquiry'
        : 'provisional'
  return {
    ok: true,
    reservationId: row.id,
    hotelId: row.hotel_id,
    roomId: row.room_id ?? '',
    status,
    reused: true,
  }
}

async function loadListingMap(
  admin: Admin,
  input: { websitePropertyId?: string | null; hotelId?: string },
): Promise<
  | { ok: true; hotelId: string; mappedRoomId: string | null; roomCategoryId: string | null }
  | { ok: false; error: string; code: string }
> {
  if (input.websitePropertyId) {
    const { data: map, error } = await admin
      .from('website_listing_maps')
      .select('hotel_id, room_id, room_category_id, is_active')
      .eq('website_property_id', input.websitePropertyId)
      .maybeSingle()
    if (error) return { ok: false, error: error.message, code: 'MAP_READ_FAILED' }
    if (!map || !map.is_active) {
      return {
        ok: false,
        error: 'This listing is not linked to a PMS property.',
        code: 'UNMAPPED',
      }
    }
    return {
      ok: true,
      hotelId: map.hotel_id,
      mappedRoomId: map.room_id,
      roomCategoryId: map.room_category_id ?? null,
    }
  }

  if (!input.hotelId) {
    return { ok: false, error: 'This listing is not linked to a PMS property.', code: 'UNMAPPED' }
  }

  const { data: maps, error } = await admin
    .from('website_listing_maps')
    .select('hotel_id, room_id, room_category_id, is_active')
    .eq('hotel_id', input.hotelId)
    .eq('is_active', true)
  if (error) return { ok: false, error: error.message, code: 'MAP_READ_FAILED' }
  const active = maps ?? []
  if (active.length === 1) {
    const map = active[0]
    return {
      ok: true,
      hotelId: map.hotel_id,
      mappedRoomId: map.room_id,
      roomCategoryId: map.room_category_id ?? null,
    }
  }
  return {
    ok: false,
    error: 'This listing is not linked to a PMS property.',
    code: 'UNMAPPED',
  }
}

async function loadMappedCategory(
  admin: Admin,
  hotelId: string,
  roomCategoryId: string | null,
): Promise<{ ok: true; categoryHotelId: string | null } | { ok: false; error: string; code: string }> {
  if (!roomCategoryId) return { ok: true, categoryHotelId: null }
  const { data: category, error } = await admin
    .from('room_categories')
    .select('id, hotel_id')
    .eq('id', roomCategoryId)
    .maybeSingle()
  if (error) return { ok: false, error: error.message, code: 'MAP_READ_FAILED' }
  if (!category || category.hotel_id !== hotelId) {
    return {
      ok: false,
      error: 'The mapped category does not belong to this hotel.',
      code: 'CATEGORY_MISMATCH',
    }
  }
  return { ok: true, categoryHotelId: category.hotel_id }
}

async function loadRoomCandidates(
  admin: Admin,
  hotelId: string,
  mappedRoomId: string | null,
  roomCategoryId: string | null,
  checkIn: string,
  checkOut: string,
  excludeReservationId?: string,
): Promise<
  | { ok: true; rooms: MappedRoomCandidate[]; categoryHotelId: string | null }
  | { ok: false; error: string; code: string }
> {
  const category = await loadMappedCategory(admin, hotelId, roomCategoryId)
  if (!category.ok) return category

  const { data: roomRows, error: roomError } = await admin
    .from('rooms')
    .select('id, hotel_id, category_id, status')
    .eq('hotel_id', hotelId)
  if (roomError) return { ok: false, error: roomError.message, code: 'MAP_READ_FAILED' }

  const byId = new Map((roomRows ?? []).map((room) => [room.id, room]))
  const available = await findAvailableRooms(admin, hotelId, checkIn, checkOut)
  const availableIds = new Set(available.map((room) => room.id))

  const rooms: MappedRoomCandidate[] = (roomRows ?? []).map((row) => {
    const sellable = !roomStatusBlocksAssignment(row.status)
    return {
      id: row.id,
      hotelId: row.hotel_id,
      categoryId: row.category_id,
      eligible: sellable && availableIds.has(row.id),
    }
  })

  if (mappedRoomId) {
    const row = byId.get(mappedRoomId)
    if (row) {
      const clash = await roomHasClash(admin, hotelId, mappedRoomId, checkIn, checkOut, {
        excludeReservationId,
      })
      const mapped = rooms.find((candidate) => candidate.id === mappedRoomId)
      if (mapped) {
        mapped.eligible = !roomStatusBlocksAssignment(row.status) && !clash
      }
    }
  }

  return { ok: true, rooms, categoryHotelId: category.categoryHotelId }
}

async function allocateAndConfirmInquiry(
  admin: Admin,
  enquiryId: string,
  seed: {
    id: string
    hotel_id: string
    room_id: string | null
    status: string
    check_in: string
    check_out: string
    website_property_id?: string | null
  },
): Promise<WebsiteEnquiryIngestResult> {
  const map = await loadListingMap(admin, {
    websitePropertyId: seed.website_property_id ?? null,
    hotelId: seed.hotel_id,
  })
  if (!map.ok) return map
  if (map.hotelId !== seed.hotel_id) {
    return { ok: false, error: 'The mapped category does not belong to this hotel.', code: 'CATEGORY_MISMATCH' }
  }

  const loaded = await loadRoomCandidates(
    admin,
    map.hotelId,
    map.mappedRoomId,
    map.roomCategoryId,
    seed.check_in,
    seed.check_out,
    seed.id,
  )
  if (!loaded.ok) return loaded

  let rooms = loaded.rooms
  let mappedRoomId = map.mappedRoomId
  const pick = {
    hotelId: map.hotelId,
    roomCategoryId: map.roomCategoryId,
    categoryHotelId: loaded.categoryHotelId,
  }

  for (let attempt = 0; attempt < ALLOCATION_CONFLICT_RETRY_LIMIT; attempt += 1) {
    const { data: current } = await admin
      .from('reservations')
      .select('id, hotel_id, room_id, status')
      .eq('id', seed.id)
      .maybeSingle()
    if (!current) {
      return { ok: false, error: 'No PMS reservation for this enquiry.', code: 'NOT_FOUND' }
    }
    if (current.status === 'confirmed' || current.status === 'pre_arrival') {
      return reusedEnquiryResult(current)
    }
    if (current.status !== 'inquiry') {
      return {
        ok: false,
        error: `Cannot confirm a stay that is ${current.status}.`,
        code: 'INVALID_STATUS',
      }
    }

    const selected = selectMappedRoom({
      ...pick,
      mappedRoomId,
      rooms,
    })
    if (!selected.ok) return selected

    const confirmed = await transitionReservation({
      reservationId: seed.id,
      hotelId: seed.hotel_id,
      toStatus: 'confirmed',
      actorRole: 'system',
      bypassRoleCheck: true,
      eventType: 'direct_confirmed',
      roomId: selected.roomId,
      payload: { source: 'website_approve', roomId: selected.roomId },
    })

    if (confirmed.success) {
      void writeAuditLog({
        hotelId: seed.hotel_id,
        actorId: null,
        actorName: 'Website',
        entityType: 'reservation',
        entityId: seed.id,
        action: 'website_confirmed',
        summary: 'Website enquiry approved → confirmed stay',
        details: { enquiryId, roomId: selected.roomId },
      })
      return {
        ok: true,
        reservationId: seed.id,
        hotelId: seed.hotel_id,
        roomId: selected.roomId,
        status: 'confirmed',
        reused: false,
      }
    }

    if (confirmed.code === 'CONCURRENT_MODIFICATION') {
      continue
    }

    if (confirmed.code === 'ROOM_CONFLICT') {
      rooms = roomsAfterConflict(rooms, selected.roomId)
      if (mappedRoomId === selected.roomId) {
        mappedRoomId = map.roomCategoryId ? null : mappedRoomId
      }
      continue
    }

    return { ok: false, error: confirmed.error ?? 'Could not confirm reservation.', code: 'TRANSITION_FAILED' }
  }

  return { ok: false, error: 'Those dates are no longer available.', code: 'ROOM_UNAVAILABLE' }
}

async function findOrCreateWebsiteGuest(
  admin: Admin,
  input: { hotelId: string; name: string; email: string; phone: string },
): Promise<{ ok: true; guestId: string } | { ok: false; error: string; code: string }> {
  const phone = input.phone.trim()
  const { data: byPhone } = await admin
    .from('guests')
    .select('id')
    .eq('hotel_id', input.hotelId)
    .eq('phone', phone)
    .maybeSingle()

  if (byPhone?.id) {
    await admin
      .from('guests')
      .update({ name: input.name, email: input.email })
      .eq('id', byPhone.id)
    return { ok: true, guestId: byPhone.id }
  }

  const { data: created, error } = await admin
    .from('guests')
    .insert({
      hotel_id: input.hotelId,
      name: input.name,
      email: input.email,
      phone,
    })
    .select('id')
    .single()

  if (error || !created) {
    return { ok: false, error: error?.message ?? 'Could not save guest.', code: 'GUEST_FAILED' }
  }
  return { ok: true, guestId: created.id }
}
