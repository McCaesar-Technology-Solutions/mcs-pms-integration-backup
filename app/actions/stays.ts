'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { computeInvoiceTaxes, noTaxInvoice, taxSnapshotFromRates } from '@/lib/tax'
import { resolveInvoiceTaxId } from '@/lib/billing/ghana-card'
import {
  guestIdDocumentColumns,
  guestIdDocumentFieldShape,
  guestIdDocumentFromRow,
  guestIdDocumentHasValue,
  parseGuestIdDocumentFields,
  refineGuestIdDocumentFields,
  type GuestIdDocumentType,
} from '@/lib/guests/id-document'
import { getHotelTaxConfig } from '@/lib/data/settings'
import { allocateInvoiceNumber } from '@/lib/invoices/numbering'
import { createOrRefreshStayInvoice, issueStayExtensionInvoice, shortenStayInvoicesLifo } from '@/lib/billing/build-stay-invoice'
import { resolveBillToName } from '@/lib/billing/bill-to'
import { createPostCheckoutCleanTask } from '@/lib/housekeeping/checkout-task'
import { phoneSchema } from '@/lib/phone'
import { generatePortalPin } from '@/lib/guest/portal-pin'
import { storeGuestPortalPin } from '@/lib/data/guest-room-access'
import {
  provisionGuestAccess,
  revokeGuestAccess,
  updateGuestAccessValidity,
  rematerializeGuestAccessForRoomMove,
} from '@/lib/access/lifecycle'
import { findAvailableRooms, occupancyWindowForCurrentStay, roomHasClash } from '@/lib/data/occupancy'
import {
  earlyCheckInOccupiedError,
  earlyCheckInQuote,
  pulledForwardInvoiceStart,
  roomStillOccupied,
} from '@/lib/reservations/early-check-in'
import {
  isLateCheckIn,
  LATE_CHECK_IN_NO_SHOW_ENDED_ERROR,
  lateCheckInEndedError,
  lateCheckInOccupiedError,
  lateCheckInQuote,
  pushedForwardInvoiceStart,
} from '@/lib/reservations/late-check-in'
import { computeDiscountAmount } from '@/lib/billing/discount'
import { AnnualBillingPeriodError, calculateStayTotal, type RateType } from '@/lib/pricing/stay-totals'
import { getRoomRates } from '@/lib/pricing/room-rates'
import {
  buildGuestLoginUrl,
  stayNights,
  todayISO,
  tokenExpiryISO,
} from '@/lib/stays/helpers'
import { addDaysISO, hotelTodayISO, isIsoDateString, normalizeHotelTimezone } from '@/lib/hotel-time'
import { revalidateStayViews } from '@/lib/stays/revalidate'
import {
  linkFolioChargesToInvoice,
  prepareCheckoutTaxesWithFolio,
} from '@/lib/folio/rollup'
import { writeAuditLog, logRoomStatusChange } from '@/lib/audit/log'
import { moneyAuditContext, putAmountChange } from '@/lib/audit/money'
import { requireAuditReason } from '@/lib/audit/reason'
import { formatGhs } from '@/lib/format/money'
import { canCheckIn, canCheckOut, canExtendStay, canMoveStayRoom, canReduceStay, canStartDisputeHold, minReduceCheckOut, parseRequiredStayNote, OCCUPYING_STATUSES, asReservationStatus, stayExtensionChangesStatus, statusAfterDisputeHoldRelease, statusAfterStayExtension } from '@/lib/reservations/lifecycle'
import { LATE_CHECKOUT_END_OF_DAY, lateCheckoutUntilMinutes } from '@/lib/cron/reservation-lifecycle-guards'
import { validateCheckoutBalance, validateCheckoutPaymentAmount } from '@/lib/reservations/checkout-validation'
import { applyStayPaymentWaterfall } from '@/lib/billing/apply-stay-payment'
import { reverseNoShowChargeOnLateCheckIn, reverseOverstayChargeOnExtend } from '@/lib/reservations/lifecycle-charges'
import { invoiceBalanceDue, stayCreditAfterShorten } from '@/lib/billing/invoice-payments'
import { runNotifyTask } from '@/lib/notifications/notify-task'
import {
  buildCheckoutInvoicePaymentState,
  finalizeReservationCheckoutPayment,
  refreshPreCheckoutPaymentStatus,
} from '@/lib/billing/reservation-payment'
import { appendReservationEvent, transitionReservation } from '@/lib/reservations/state-machine'
import { normalizeActorRole } from '@/lib/reservations/transitions'
import { resolveEmergencyGapCheckOut } from '@/lib/reservations/emergency-gap'
import {
  findPendingStayShortenRequest,
  stayShortenRequestPayloadSchema,
  STAY_SHORTEN_APPROVED_EVENT,
  STAY_SHORTEN_CANCELLED_EVENT,
  STAY_SHORTEN_REJECTED_EVENT,
  STAY_SHORTEN_REQUESTED_EVENT,
  type StayShortenApprovalEvent,
} from '@/lib/reservations/stay-shorten-approval'
import type { InvoiceExportRow } from '@/lib/export/types'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import type { PaymentMethod, ReservationChannel } from '@/types'
import { z } from 'zod'

export type StayActionResult<T = void> =
  | { success: true; data?: T }
  | { success: false; error: string; suggestions?: { id: string; number: string }[] }

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'mtn_momo',
  'telecel_cash',
  'airteltigo',
  'visa',
  'mastercard',
  'cash',
  'bank_transfer',
]

const stayShortenRequestInputSchema = z.object({
  reservationId: z.string().uuid(),
  newCheckOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

const stayShortenDecisionInputSchema = z.object({
  reservationId: z.string().uuid(),
  requestEventId: z.string().uuid(),
})

const stayShortenRejectionInputSchema = stayShortenDecisionInputSchema.extend({
  reason: z.string().trim().min(3).max(200),
})

const checkInStaySchema = z.object({
  phone: phoneSchema,
  email: z.string().email().optional().or(z.literal('')),
  guestId: z.string().uuid().optional(),
  guestName: z.string().min(2).optional(),
  ...guestIdDocumentFieldShape,
  /** Optional GRA tax on the stay invoice created at check-in (default off). */
  includeTax: z.boolean().optional(),
  billToSameAsGuest: z.boolean().optional(),
  billToName: z.string().max(120).optional().or(z.literal('')),
}).superRefine(refineGuestIdDocumentFields)

const walkInCheckInSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: phoneSchema,
  email: z.string().email().optional().or(z.literal('')),
  ...guestIdDocumentFieldShape,
  roomId: z.string().uuid(),
  checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rateType: z.enum(['nightly', 'weekly', 'monthly', 'annual']).optional(),
  nightlyRate: z.coerce.number().min(0).optional(),
  weeklyRate: z.coerce.number().min(0).optional(),
  monthlyRate: z.coerce.number().min(0).optional(),
  annualRate: z.coerce.number().min(0).optional(),
  includeTax: z.boolean().optional(),
  billToSameAsGuest: z.boolean().optional(),
  billToName: z.string().max(120).optional().or(z.literal('')),
}).superRefine(refineGuestIdDocumentFields)

const emergencyCheckoutGapSchema = z
  .object({
    reservationId: z.string().uuid(),
    gapName: z.string().trim().min(2).max(120),
    gapPhone: phoneSchema,
    gapEmail: z.string().email().optional().or(z.literal('')),
    gapCheckOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    gapNightlyRate: z.coerce.number().min(0).optional(),
    paymentMethod: z
      .enum([
        'mtn_momo',
        'telecel_cash',
        'airteltigo',
        'visa',
        'mastercard',
        'cash',
        'bank_transfer',
      ])
      .optional(),
    includeTax: z.boolean().optional(),
    reason: z.string().max(200),
    ...guestIdDocumentFieldShape,
  })
  .superRefine(refineGuestIdDocumentFields)

async function requireManager() {
  const result = await requireVerifiedStaff()
  if (!result.ok) return { supabase: result.supabase, profile: null, userId: null }
  return { supabase: result.supabase, profile: result.profile, userId: result.userId }
}

async function getStayShortenApprovalEvents(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  reservationId: string,
): Promise<{ events: StayShortenApprovalEvent[]; error?: string }> {
  const { data, error } = await admin
    .from('reservation_events')
    .select('id, event_type, actor_id, payload, created_at')
    .eq('hotel_id', hotelId)
    .eq('reservation_id', reservationId)
    .in('event_type', [
      STAY_SHORTEN_REQUESTED_EVENT,
      STAY_SHORTEN_APPROVED_EVENT,
      STAY_SHORTEN_REJECTED_EVENT,
      STAY_SHORTEN_CANCELLED_EVENT,
    ])

  if (error) return { events: [], error: error.message }
  return { events: (data ?? []) as StayShortenApprovalEvent[] }
}

async function getRoomNightlyRate(
  admin: ReturnType<typeof createAdminClient>,
  roomId: string,
): Promise<number> {
  const { data } = await admin
    .from('rooms')
    .select('nightly_rate, room_categories(default_nightly_rate)')
    .eq('id', roomId)
    .maybeSingle()

  if (data?.nightly_rate != null) return Number(data.nightly_rate)
  const cat = data?.room_categories as { default_nightly_rate?: number } | null
  return Number(cat?.default_nightly_rate ?? 0)
}

async function computeCheckoutTaxes(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  checkIn: string,
  effectiveCheckOut: string,
  roomId: string | null | undefined,
  rateTypeInput?: string | null,
  nightlyRateInput?: number | null,
  monthlyRateInput?: number | null,
  totalAmountInput?: number | null,
  plannedCheckOut?: string | null,
  includeTax = false,
  weeklyRateInput?: number | null,
  annualRateInput?: number | null,
) {
  const { vatMode, rates } = await getHotelTaxConfig(hotelId)

  let chargeAmount = 0
  if (
    totalAmountInput != null &&
    plannedCheckOut &&
    effectiveCheckOut === plannedCheckOut
  ) {
    chargeAmount = Number(totalAmountInput)
  } else if (roomId) {
    const rateType = (rateTypeInput ?? 'nightly') as RateType
    const roomRates = await getRoomRates(admin, roomId)
    const nightlyRate =
      nightlyRateInput != null ? Number(nightlyRateInput) : roomRates.nightlyRate
    const weeklyRate =
      weeklyRateInput != null ? Number(weeklyRateInput) : roomRates.weeklyRate
    const monthlyRate =
      monthlyRateInput != null ? Number(monthlyRateInput) : roomRates.monthlyRate
    const annualRate =
      annualRateInput != null ? Number(annualRateInput) : roomRates.annualRate
    chargeAmount = calculateStayTotal(
      rateType,
      checkIn,
      effectiveCheckOut,
      nightlyRate,
      monthlyRate,
      weeklyRate,
      annualRate,
    )
  }

  const taxes = includeTax
    ? computeInvoiceTaxes(chargeAmount, vatMode, rates)
    : noTaxInvoice(chargeAmount)
  return { chargeAmount, taxes, vatMode, rates }
}

async function findInHouseGuestByPhone(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  phone: string,
  excludeGuestId?: string,
): Promise<string | null> {
  const digits = phone.replace(/\D/g, '')
  const { data: guests } = await admin
    .from('guests')
    .select('id, phone, check_in, check_out')
    .eq('hotel_id', hotelId)

  const today = todayISO()
  for (const g of guests ?? []) {
    if (excludeGuestId && g.id === excludeGuestId) continue
    if (!g.phone || g.phone.replace(/\D/g, '') !== digits) continue
    if (g.check_in && g.check_out && g.check_in <= today && g.check_out >= today) {
      const { data: activeRes } = await admin
        .from('reservations')
        .select('id')
        .eq('guest_id', g.id)
        .in('status', [...OCCUPYING_STATUSES])
        .maybeSingle()
      if (activeRes) return g.id
    }
  }
  return null
}

export async function searchGuests(query: string): Promise<
  StayActionResult<{
    id: string
    name: string
    phone: string | null
    email: string | null
    idDocumentType: GuestIdDocumentType | null
    idDocumentNumber: string | null
    idDocumentCountry: string | null
    ghanaCardNumber: string | null
  }[]>
> {
  const { profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const q = query.trim().replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim()
  if (q.length < 2) return { success: true, data: [] }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('guests')
    .select('id, name, phone, email, ghana_card_number, id_document_type, id_document_number, id_document_country')
    .eq('hotel_id', profile.hotel_id)
    .or(
      `name.ilike.%${q}%,phone.ilike.%${q}%,email.ilike.%${q}%,ghana_card_number.ilike.%${q}%,id_document_number.ilike.%${q}%`,
    )
    .order('name')
    .limit(8)

  if (error) return { success: false, error: error.message }
  return {
    success: true,
    data: (data ?? []).map((g) => {
      const doc = guestIdDocumentFromRow(g)
      return {
        id: g.id,
        name: g.name,
        phone: g.phone,
        email: g.email,
        idDocumentType: doc.type,
        idDocumentNumber: doc.number,
        idDocumentCountry: doc.country,
        ghanaCardNumber: doc.type === 'ghana_card' ? doc.number : null,
      }
    }),
  }
}

export async function checkInStay(
  reservationId: string,
  input: {
    phone: string
    email?: string
    guestId?: string
    guestName?: string
    idDocumentType?: 'ghana_card' | 'passport' | 'drivers_license' | null
    idDocumentNumber?: string
    idDocumentCountry?: string
    includeTax?: boolean
    billToSameAsGuest?: boolean
    billToName?: string
  },
  opts?: { quiet?: boolean },
): Promise<
  StayActionResult<{
    loginUrl: string
    token: string
    guestId: string
    portalPin: string
    invoiceId: string | null
    invoicePreview?: InvoiceExportRow
    invoiceError?: string
  }>
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = checkInStaySchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }
  const idParsed = parseGuestIdDocumentFields(parsed.data)
  if (!idParsed.ok) return { success: false, error: idParsed.error }
  const idPatch = guestIdDocumentHasValue(idParsed.value)
    ? guestIdDocumentColumns(idParsed.value)
    : {}

  const { supabase, profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (!canCheckIn(reservation.status)) {
    return { success: false, error: 'Only confirmed, pre-arrival, or recoverable no-show reservations can be checked in.' }
  }
  if (!reservation.room_id) return { success: false, error: 'Reservation has no room assigned.' }

  const { data: hotelTzRow } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const hotelToday = hotelTodayISO(normalizeHotelTimezone(hotelTzRow?.timezone))
  const rateType = (reservation.rate_type ?? 'nightly') as RateType
  const roomRates =
    reservation.nightly_rate == null ||
    reservation.weekly_rate == null ||
    reservation.monthly_rate == null ||
    reservation.annual_rate == null
      ? await getRoomRates(admin, reservation.room_id)
      : null
  const nightlyRate =
    reservation.nightly_rate != null ? Number(reservation.nightly_rate) : (roomRates?.nightlyRate ?? 0)
  const weeklyRate =
    reservation.weekly_rate != null ? Number(reservation.weekly_rate) : (roomRates?.weeklyRate ?? 0)
  const monthlyRate =
    reservation.monthly_rate != null ? Number(reservation.monthly_rate) : (roomRates?.monthlyRate ?? 0)
  const annualRate =
    reservation.annual_rate != null ? Number(reservation.annual_rate) : (roomRates?.annualRate ?? 0)
  const earlyQuote = earlyCheckInQuote({
    bookedCheckIn: reservation.check_in,
    checkOut: reservation.check_out,
    hotelToday,
    rateType,
    nightlyRate,
    weeklyRate,
    monthlyRate,
    annualRate,
  })
  // In-house enrollment (`quiet`) keeps the recorded past arrival; do not treat it as a late arrival.
  const lateQuote = opts?.quiet
    ? null
    : lateCheckInQuote({
        bookedCheckIn: reservation.check_in,
        checkOut: reservation.check_out,
        hotelToday,
        rateType,
        nightlyRate,
        weeklyRate,
        monthlyRate,
        annualRate,
      })
  if (!opts?.quiet && isLateCheckIn(reservation.check_in, hotelToday) && !lateQuote) {
    return { success: false, error: lateCheckInEndedError(reservation.check_out) }
  }
  if (reservation.status === 'no_show' && !lateQuote) {
    return { success: false, error: LATE_CHECK_IN_NO_SHOW_ENDED_ERROR }
  }
  const dateQuote = earlyQuote ?? lateQuote
  const effectiveCheckIn = dateQuote?.effectiveCheckIn ?? reservation.check_in

  if (dateQuote) {
    const { data: occupying } = await admin
      .from('reservations')
      .select('status, guest_name')
      .eq('hotel_id', profile.hotel_id)
      .eq('room_id', reservation.room_id)
      .neq('id', reservationId)
      .in('status', [...OCCUPYING_STATUSES])
      .limit(1)
    const stillInRoom = occupying?.[0]
    if (stillInRoom && roomStillOccupied([stillInRoom.status])) {
      return {
        success: false,
        error: earlyQuote
          ? earlyCheckInOccupiedError(stillInRoom.guest_name)
          : lateCheckInOccupiedError(stillInRoom.guest_name),
      }
    }
  }

  const clashOpts = {
    excludeReservationId: reservationId,
    excludeGuestId: reservation.guest_id ?? undefined,
  }
  if (
    await roomHasClash(
      admin,
      profile.hotel_id,
      reservation.room_id,
      effectiveCheckIn,
      reservation.check_out,
      clashOpts,
    )
  ) {
    const suggestions = await findAvailableRooms(
      admin,
      profile.hotel_id,
      effectiveCheckIn,
      reservation.check_out,
      clashOpts,
    )
    return {
      success: false,
      error: 'That room is already occupied for these dates.',
      suggestions,
    }
  }

  const duplicateGuest = await findInHouseGuestByPhone(
    admin,
    profile.hotel_id,
    parsed.data.phone,
    parsed.data.guestId,
  )
  if (duplicateGuest) {
    return {
      success: false,
      error: 'Another guest with this phone is already checked in. Use a different contact or check them out first.',
    }
  }

  const guestName = parsed.data.guestName?.trim() || reservation.guest_name
  const token = crypto.randomUUID()
  const stayCheckIn = effectiveCheckIn
  const tokenExpiresAt = tokenExpiryISO(reservation.check_out)
  const portalPin = generatePortalPin()

  let guestId = parsed.data.guestId ?? reservation.guest_id ?? null
  let guestWasCreated = false
  let guestSnapshot: {
    name: string
    phone: string | null
    email: string | null
    room_id: string | null
    check_in: string | null
    check_out: string | null
    token: string | null
    token_expires_at: string | null
  } | null = null

  if (guestId) {
    const { data: existing } = await admin
      .from('guests')
      .select('id, name, phone, email, room_id, check_in, check_out, token, token_expires_at')
      .eq('id', guestId)
      .eq('hotel_id', profile.hotel_id)
      .maybeSingle()
    if (!existing) return { success: false, error: 'Guest not found.' }
    guestSnapshot = {
      name: existing.name,
      phone: existing.phone,
      email: existing.email,
      room_id: existing.room_id,
      check_in: existing.check_in,
      check_out: existing.check_out,
      token: existing.token,
      token_expires_at: existing.token_expires_at,
    }

    const { error: guestError } = await admin
      .from('guests')
      .update({
        name: guestName,
        phone: parsed.data.phone.trim(),
        email: parsed.data.email || null,
        ...idPatch,
        room_id: reservation.room_id,
        check_in: stayCheckIn,
        check_out: reservation.check_out,
        token,
        token_expires_at: tokenExpiresAt,
      })
      .eq('id', guestId)

    if (guestError) return { success: false, error: guestError.message }
    await storeGuestPortalPin(guestId, portalPin)
  } else {
    const { data: newGuest, error: guestError } = await admin
      .from('guests')
      .insert({
        hotel_id: profile.hotel_id,
        room_id: reservation.room_id,
        name: guestName,
        phone: parsed.data.phone.trim(),
        email: parsed.data.email || null,
        ...guestIdDocumentColumns(idParsed.value),
        check_in: stayCheckIn,
        check_out: reservation.check_out,
        token,
        token_expires_at: tokenExpiresAt,
        enrolled_by: userId,
      })
      .select('id')
      .single()

    if (guestError || !newGuest) return { success: false, error: 'Could not create guest record.' }
    guestId = newGuest.id
    guestWasCreated = true
    await storeGuestPortalPin(guestId, portalPin)
  }

  const checkInTotal = dateQuote?.newTotal
  const { error: resError } = await admin
    .from('reservations')
    .update({
      guest_id: guestId,
      guest_name: guestName,
      ...(reservation.status === 'no_show' ? { room_held_until: null } : {}),
      ...(dateQuote && checkInTotal != null
        ? {
            check_in: stayCheckIn,
            total_amount: checkInTotal,
            discount_amount: computeDiscountAmount(
              checkInTotal,
              reservation.discount_type,
              reservation.discount_value,
            ),
          }
        : {}),
    })
    .eq('id', reservationId)

  if (resError) return { success: false, error: resError.message }

  const { data: roomBeforeCheckIn } = await admin
    .from('rooms')
    .select('number, status')
    .eq('id', reservation.room_id)
    .maybeSingle()

  const transition = await transitionReservation({
    reservationId,
    hotelId: profile.hotel_id,
    toStatus: 'checked_in',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      guestPhone: parsed.data.phone.trim(),
      roomNumber: roomBeforeCheckIn?.number ?? null,
      portalToken: token,
      ...(opts?.quiet ? { suppressGuestNotify: true } : {}),
    },
  })
  if (!transition.success) {
    if (guestWasCreated && guestId) {
      await admin.from('guests').delete().eq('id', guestId)
    } else if (guestId && guestSnapshot) {
      await admin
        .from('guests')
        .update({
          name: guestSnapshot.name,
          phone: guestSnapshot.phone,
          email: guestSnapshot.email,
          room_id: guestSnapshot.room_id,
          check_in: guestSnapshot.check_in,
          check_out: guestSnapshot.check_out,
          token: guestSnapshot.token,
          token_expires_at: guestSnapshot.token_expires_at,
        })
        .eq('id', guestId)
    }
    await admin
      .from('reservations')
      .update({
        guest_id: guestWasCreated ? reservation.guest_id : guestId,
        ...(reservation.status === 'no_show'
          ? { room_held_until: reservation.room_held_until ?? null }
          : {}),
        ...(dateQuote
          ? {
              check_in: reservation.check_in,
              total_amount: reservation.total_amount,
              discount_amount: reservation.discount_amount,
            }
          : {}),
      })
      .eq('id', reservationId)
    return { success: false, error: transition.error ?? 'Check-in failed.' }
  }

  const loginUrl = await buildGuestLoginUrl(token)

  const roomRow = roomBeforeCheckIn

  if (roomBeforeCheckIn && roomBeforeCheckIn.status !== 'occupied') {
    void logRoomStatusChange({
      hotelId: profile.hotel_id,
      actorId: userId,
      actorName: profile.name,
      roomId: reservation.room_id,
      roomNumber: roomBeforeCheckIn.number,
      from: roomBeforeCheckIn.status ?? 'available',
      to: 'occupied',
      reason: 'check-in',
    })
  }

  revalidateStayViews()

  const checkInAuditDetails = moneyAuditContext({
    actorRole: profile.role,
    guestName,
    roomNumber: roomRow?.number ?? null,
    reservationId,
    amount: earlyQuote?.addedAmount ?? lateQuote?.removedAmount ?? null,
  })
  if (dateQuote) {
    putAmountChange(checkInAuditDetails, 'total', dateQuote.previousTotal, dateQuote.newTotal)
  }
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'checked_in',
    details: Object.keys(checkInAuditDetails).length > 0 ? checkInAuditDetails : undefined,
    summary: opts?.quiet
      ? `${guestName} registered in house${roomRow?.number ? ` — Room ${roomRow.number}` : ''} (${stayCheckIn} → ${reservation.check_out})`
      : earlyQuote
        ? `${guestName} checked in early${roomRow?.number ? ` — Room ${roomRow.number}` : ''} (${reservation.check_in} moved to ${stayCheckIn}, +${earlyQuote.extraNights} night${earlyQuote.extraNights === 1 ? '' : 's'}, through ${reservation.check_out})`
        : lateQuote
          ? `${guestName} checked in late${roomRow?.number ? ` — Room ${roomRow.number}` : ''} (${reservation.check_in} moved to ${stayCheckIn}, −${lateQuote.droppedNights} night${lateQuote.droppedNights === 1 ? '' : 's'}, through ${reservation.check_out})`
        : `${guestName} checked in${roomRow?.number ? ` — Room ${roomRow.number}` : ''} (${stayCheckIn} → ${reservation.check_out})`,
  })

  void provisionGuestAccess({
    hotelId: profile.hotel_id,
    guestId,
    reservationId,
    roomId: reservation.room_id,
    guestName,
    checkIn: stayCheckIn,
    checkOut: reservation.check_out,
    doorPin: portalPin,
  })

  // Pay-before-enter: create the stay invoice at check-in (pending). Checkout updates stay bills in place and puts extras on the latest.
  let invoiceId: string | null = null
  let invoicePreview: InvoiceExportRow | undefined
  let invoiceError: string | undefined
  const paymentMethod = (
    reservation.payment_method &&
    ['mtn_momo', 'telecel_cash', 'airteltigo', 'visa', 'mastercard', 'cash', 'bank_transfer'].includes(
      reservation.payment_method,
    )
      ? reservation.payment_method
      : 'cash'
  ) as PaymentMethod

  if (lateQuote) {
    await reverseNoShowChargeOnLateCheckIn(admin, {
      hotelId: profile.hotel_id,
      reservationId,
      guestId,
      actorId: userId,
    })
  }

  if (earlyQuote || lateQuote) {
    const { data: priorInvoices } = await admin
      .from('invoices')
      .select('id, billing_period_start')
      .eq('reservation_id', reservationId)
      .eq('hotel_id', profile.hotel_id)
      .order('billing_period_start', { ascending: true })
    const firstInvoice = priorInvoices?.[0]
    const nextStart = earlyQuote
      ? pulledForwardInvoiceStart(firstInvoice?.billing_period_start, stayCheckIn)
      : pushedForwardInvoiceStart(firstInvoice?.billing_period_start, stayCheckIn)
    if (firstInvoice && nextStart) {
      await admin.from('invoices').update({ billing_period_start: nextStart }).eq('id', firstInvoice.id)
    }
  }

  try {
    const issued = await createOrRefreshStayInvoice(admin, {
      reservation: {
        ...reservation,
        guest_id: guestId,
        guest_name: guestName,
        check_in: stayCheckIn,
        total_amount: dateQuote ? dateQuote.newTotal : reservation.total_amount,
        discount_amount: dateQuote
          ? computeDiscountAmount(dateQuote.newTotal, reservation.discount_type, reservation.discount_value)
          : reservation.discount_amount,
      },
      repriceIssued: Boolean(dateQuote),
      paymentMethod,
      markAsPaid: false,
      includeTax: parsed.data.includeTax === true,
      guestPhone: parsed.data.phone.trim(),
      roomNumber: roomRow?.number ?? null,
      billToSameAsGuest: parsed.data.billToSameAsGuest,
      billToName: parsed.data.billToName,
    })
    invoiceId = issued.invoiceId
    invoicePreview = issued.invoicePreview
    if (dateQuote) {
      await refreshPreCheckoutPaymentStatus(admin, reservationId)
    }
    // Ensure Billing / reservation lists pick up the new stay invoice.
    revalidateStayViews()
  } catch (err) {
    if (dateQuote) {
      await refreshPreCheckoutPaymentStatus(admin, reservationId)
    }
    invoiceError = err instanceof Error ? err.message : 'Could not create stay invoice.'
    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: userId,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: reservationId,
      action: 'invoice_failed',
      summary: `Check-in invoice failed for ${guestName}: ${invoiceError}`,
    })
  }

  return {
    success: true,
    data: { loginUrl, token, guestId, portalPin, invoiceId, invoicePreview, invoiceError },
  }
}

export async function walkInCheckIn(input: unknown): Promise<
  StayActionResult<{
    loginUrl: string
    token: string
    reservationId: string
    guestId: string
    portalPin: string
  }>
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = walkInCheckInSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid walk-in check-in details.',
    }
  }

  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const checkIn = todayISO()
  if (parsed.data.checkOut <= checkIn) {
    return { success: false, error: 'Check-out must be a future date.' }
  }

  const admin = createAdminClient()

  if (await roomHasClash(admin, profile.hotel_id, parsed.data.roomId, checkIn, parsed.data.checkOut)) {
    const suggestions = await findAvailableRooms(admin, profile.hotel_id, checkIn, parsed.data.checkOut)
    return {
      success: false,
      error: 'That room is already occupied for these dates.',
      suggestions,
    }
  }

  const rateType = parsed.data.rateType ?? 'nightly'
  if (rateType === 'weekly' && (parsed.data.weeklyRate ?? 0) <= 0) {
    return { success: false, error: 'Enter a weekly rate.' }
  }
  if (rateType === 'monthly' && (parsed.data.monthlyRate ?? 0) <= 0) {
    return { success: false, error: 'Enter a monthly rate.' }
  }
  if (rateType === 'annual' && (parsed.data.annualRate ?? 0) <= 0) {
    return { success: false, error: 'Enter an annual rate.' }
  }
  const roomRates = await getRoomRates(admin, parsed.data.roomId)
  const nightlyRate =
    rateType === 'nightly' ? (parsed.data.nightlyRate ?? roomRates.nightlyRate) : roomRates.nightlyRate
  const weeklyRate =
    rateType === 'weekly' ? (parsed.data.weeklyRate ?? roomRates.weeklyRate) : roomRates.weeklyRate
  const monthlyRate =
    rateType === 'monthly' ? (parsed.data.monthlyRate ?? roomRates.monthlyRate) : roomRates.monthlyRate
  const annualRate =
    rateType === 'annual' ? (parsed.data.annualRate ?? roomRates.annualRate) : roomRates.annualRate
  let total: number
  try {
    total = calculateStayTotal(
      rateType,
      checkIn,
      parsed.data.checkOut,
      nightlyRate,
      monthlyRate,
      weeklyRate,
      annualRate,
    )
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) {
      return { success: false, error: error.message }
    }
    throw error
  }

  const { data: reservation, error: resError } = await admin
    .from('reservations')
    .insert({
      hotel_id: profile.hotel_id,
      room_id: parsed.data.roomId,
      guest_name: parsed.data.name.trim(),
      check_in: checkIn,
      check_out: parsed.data.checkOut,
      status: 'inquiry',
      channel: 'walk_in' as ReservationChannel,
      rate_type: rateType,
      nightly_rate: nightlyRate,
      weekly_rate: weeklyRate,
      monthly_rate: monthlyRate,
      annual_rate: annualRate,
      total_amount: total,
      created_by: userId,
    })
    .select('id')
    .single()

  if (resError || !reservation) {
    return { success: false, error: resError?.message ?? 'Could not create stay.' }
  }

  const confirmed = await transitionReservation({
    reservationId: reservation.id,
    hotelId: profile.hotel_id,
    toStatus: 'confirmed',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: { walkIn: true },
  })
  if (!confirmed.success) {
    await admin.from('reservations').delete().eq('id', reservation.id)
    if (confirmed.code === 'ROOM_CONFLICT') {
      const suggestions = await findAvailableRooms(admin, profile.hotel_id, checkIn, parsed.data.checkOut)
      return {
        success: false,
        error: 'That room was just booked for these dates. Pick another room.',
        suggestions,
      }
    }
    return { success: false, error: confirmed.error ?? 'Could not confirm walk-in stay.' }
  }

  const { data: walkInRoom } = await admin
    .from('rooms')
    .select('number')
    .eq('id', parsed.data.roomId)
    .maybeSingle()

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'created',
    summary: `Walk-in booking for ${parsed.data.name.trim()}${walkInRoom?.number ? ` — Room ${walkInRoom.number}` : ''} (${checkIn} → ${parsed.data.checkOut})`,
  })

  const checkInResult = await checkInStay(reservation.id, {
    phone: parsed.data.phone,
    email: parsed.data.email,
    guestName: parsed.data.name.trim(),
    idDocumentType: parsed.data.idDocumentType,
    idDocumentNumber: parsed.data.idDocumentNumber,
    idDocumentCountry: parsed.data.idDocumentCountry,
    includeTax: parsed.data.includeTax === true,
    billToSameAsGuest: parsed.data.billToSameAsGuest,
    billToName: parsed.data.billToName,
  })

  if (!checkInResult.success || !checkInResult.data) {
    await admin.from('reservations').delete().eq('id', reservation.id)
    return {
      success: false,
      error: checkInResult.success ? 'Check-in failed.' : checkInResult.error,
    }
  }

  return {
    success: true,
    data: {
      ...checkInResult.data,
      reservationId: reservation.id,
    },
  }
}

type StayDepartureStatus = 'checked_out' | 'walkout'

async function executeStayCheckout(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    reservation: {
      id: string
      hotel_id: string
      room_id: string | null
      guest_id: string | null
      guest_name: string
      nightly_rate: number | null
      weekly_rate: number | null
      monthly_rate: number | null
      annual_rate?: number | null
      rate_type: string | null
      total_amount: number | null
      amount_paid: number | null
      check_in: string
      check_out: string
      status: string | null
    }
    profile: { hotel_id: string; id: string; name: string | null; role: string }
    userId: string
    paymentMethod: PaymentMethod
    earlyCheckout?: boolean
    includeTax: boolean
    billToSameAsGuest?: boolean
    billToName?: string | null
    departureStatus: StayDepartureStatus
    paymentAmount?: number
    payFullBalance?: boolean
    /** Emergency gap stays reoccupy the room immediately, so skip the clean task. */
    skipTurnover?: boolean
  },
): Promise<StayActionResult<{ invoiceId: string | null; invoicePreview?: InvoiceExportRow }>> {
  const { reservation, profile, userId } = input
  const { data: hotelTzRow } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotelTzRow?.timezone))
  const actorRole = normalizeActorRole(profile.role)
  const isWalkout = input.departureStatus === 'walkout'
  const settleBalance = !isWalkout
  const earlyCheckout =
    input.earlyCheckout === true && today < reservation.check_out

  let guestPhone: string | null = null
  let roomNumber: string | null = null
  if (reservation.guest_id) {
    const { data: guestRow } = await admin
      .from('guests')
      .select('phone')
      .eq('id', reservation.guest_id)
      .maybeSingle()
    guestPhone = guestRow?.phone?.trim() ?? null
  }
  if (reservation.room_id) {
    const { data: roomRow } = await admin
      .from('rooms')
      .select('number')
      .eq('id', reservation.room_id)
      .maybeSingle()
    roomNumber = roomRow?.number ?? null
  }

  // Departure date may move to today; billing always keeps the booked check-out
  // (early checkout does not refund / credit unused nights — use Shorten stay for that).
  const departureCheckOut = earlyCheckout ? today : reservation.check_out
  if (departureCheckOut <= reservation.check_in) {
    return { success: false, error: 'Check-out must be after check-in.' }
  }

  let invoiceId: string | null = null
  let invoicePreview: InvoiceExportRow | undefined
  let taxesTotal = 0
  let folioSubtotal = 0

  try {
    const issued = await createOrRefreshStayInvoice(admin, {
      reservation,
      paymentMethod: input.paymentMethod,
      markAsPaid: false,
      includeTax: input.includeTax,
      effectiveCheckOut: reservation.check_out,
      guestPhone,
      roomNumber,
      billToSameAsGuest: input.billToSameAsGuest,
      billToName: input.billToName,
    })
    invoiceId = issued.invoiceId
    invoicePreview = issued.invoicePreview
    taxesTotal = issued.stayTotals.total
    folioSubtotal = issued.folioSubtotal

    if (!isWalkout && settleBalance) {
      let amountPaid = issued.stayTotals.paid
      const balanceDue = invoiceBalanceDue(taxesTotal, amountPaid)

      if (balanceDue > 0.009) {
        const payAmount = input.payFullBalance
          ? balanceDue
          : (input.paymentAmount ?? balanceDue)
        const amountCheck = validateCheckoutPaymentAmount({
          balanceDue,
          paymentAmount: payAmount,
        })
        if (!amountCheck.ok) {
          return { success: false, error: amountCheck.error }
        }

        if (payAmount > 0.009) {
          const payment = await applyStayPaymentWaterfall(admin, {
            hotelId: profile.hotel_id,
            reservationId: reservation.id,
            amount: payAmount,
            paymentMethod: input.paymentMethod,
            provider: 'manual',
            idempotencyKeyPrefix: `checkout-collect:${reservation.id}:${Date.now()}`,
            phase: 'checkout',
            metadata: { source: 'checkout_collect' },
          })
          if (!payment.ok) {
            return { success: false, error: payment.error }
          }
          amountPaid = Math.round((amountPaid + payment.amountApplied) * 100) / 100
        }
      }

      const balanceCheck = validateCheckoutBalance({
        invoiceTotal: taxesTotal,
        amountPaid,
      })
      if (!balanceCheck.ok) {
        return { success: false, error: balanceCheck.error }
      }
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not create or refresh invoice.',
    }
  }

  await admin
    .from('reservations')
    .update({
      check_out: departureCheckOut,
      total_amount: taxesTotal,
    })
    .eq('id', reservation.id)

  const departed = await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: input.departureStatus,
    actorId: userId,
    actorRole,
    skipRoomStatus: input.skipTurnover === true,
    payload: {
      paymentMethod: input.paymentMethod,
      folioSubtotal,
      walkout: isWalkout,
      earlyCheckout,
    },
  })
  if (!departed.success) {
    return {
      success: false,
      error: departed.error ?? `Could not complete ${isWalkout ? 'walkout' : 'checkout'}.`,
    }
  }

  await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: 'post_stay',
    actorId: userId,
    actorRole: 'system',
    bypassRoleCheck: true,
  })

  if (reservation.guest_id) {
    await admin
      .from('guests')
      .update({
        check_out: departureCheckOut,
        room_id: null,
        token: null,
        token_expires_at: new Date().toISOString(),
      })
      .eq('id', reservation.guest_id)

    void revokeGuestAccess({
      hotelId: reservation.hotel_id,
      guestId: reservation.guest_id,
      reservationId: reservation.id,
    })
  }

  if (reservation.room_id) {
    const { data: roomBeforeCheckout } = await admin
      .from('rooms')
      .select('number, status')
      .eq('id', reservation.room_id)
      .maybeSingle()

    if (!input.skipTurnover) {
      if (roomBeforeCheckout && roomBeforeCheckout.status !== 'cleaning') {
        void logRoomStatusChange({
          hotelId: profile.hotel_id,
          actorId: userId,
          actorName: profile.name,
          roomId: reservation.room_id,
          roomNumber: roomBeforeCheckout.number,
          from: roomBeforeCheckout.status ?? 'available',
          to: 'cleaning',
          reason: isWalkout ? 'walkout' : earlyCheckout ? 'early-checkout' : 'check-out',
        })
      }

      const taskCreated = await createPostCheckoutCleanTask(admin, {
        hotelId: reservation.hotel_id,
        roomId: reservation.room_id,
        guestName: reservation.guest_name,
        createdBy: userId,
      })
      if (!taskCreated) {
        void writeAuditLog({
          hotelId: profile.hotel_id,
          actorId: userId,
          actorName: profile.name,
          entityType: 'room',
          entityId: reservation.room_id,
          action: 'housekeeping_task_failed',
          summary: `Checkout clean task was not created for ${reservation.guest_name}`,
        })
      }
    }
  }

  if ((guestPhone || reservation.guest_id) && !isWalkout) {
    void import('@/lib/notifications/stays').then(({ notifyGuestCheckedOut }) =>
      runNotifyTask(
        notifyGuestCheckedOut({
          hotelId: reservation.hotel_id,
          reservationId: reservation.id,
          guestId: reservation.guest_id,
          phone: guestPhone,
          guestName: reservation.guest_name,
          totalGhs: taxesTotal,
          paid: !isWalkout && settleBalance,
        }),
        {
          templateKey: 'guest_checked_out',
          hotelId: reservation.hotel_id,
          channel: 'sms',
        },
      )
    )
  }

  revalidateStayViews()

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: isWalkout ? 'walkout' : 'checked_out',
    summary: isWalkout
      ? `${reservation.guest_name} walkout — ₵${taxesTotal.toLocaleString()} balance due`
      : `${reservation.guest_name} checked out — ₵${taxesTotal.toLocaleString()} (${input.paymentMethod.replace(/_/g, ' ')}, ${invoicePreview?.paymentStatus === 'paid' ? 'paid' : 'pending'})${folioSubtotal > 0 ? ` incl. ₵${folioSubtotal} folio` : ''}`,
  })

  return { success: true, data: { invoiceId, invoicePreview } }
}

export async function beginCheckoutStay(reservationId: string): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, status, guest_name')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  const canBegin =
    canCheckOut(reservation.status) || reservation.status === 'dispute_hold'
  if (!canBegin) {
    return { success: false, error: 'Only in-house stays can begin checkout.' }
  }

  const result = await transitionReservation({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    toStatus: 'checkout_in_progress',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
  })

  if (!result.success) {
    return { success: false, error: result.error ?? 'Could not begin checkout.' }
  }

  revalidateStayViews()
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'checkout_initiated',
    summary: `${reservation.guest_name}: checkout started (folio locked)`,
  })

  return { success: true }
}

export async function completeCheckoutStay(input: {
  reservationId: string
  paymentMethod: PaymentMethod
  earlyCheckout?: boolean
  includeTax?: boolean
  billToSameAsGuest?: boolean
  billToName?: string | null
  paymentAmount?: number
  payFullBalance?: boolean
}): Promise<StayActionResult<{ invoiceId: string | null; invoicePreview?: InvoiceExportRow }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }
  if (!VALID_PAYMENT_METHODS.includes(input.paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }

  const admin = createAdminClient()
  const includeTax = input.includeTax === true
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', input.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'checkout_in_progress') {
    return {
      success: false,
      error: 'Begin checkout first, then complete payment and check-out.',
    }
  }

  return executeStayCheckout(admin, {
    reservation,
    profile: { ...profile, hotel_id: profile.hotel_id },
    userId,
    paymentMethod: input.paymentMethod,
    earlyCheckout: input.earlyCheckout,
    includeTax,
    billToSameAsGuest: input.billToSameAsGuest,
    billToName: input.billToName,
    paymentAmount: input.paymentAmount,
    payFullBalance: input.payFullBalance,
    departureStatus: 'checked_out',
  })
}

export async function checkOutStay(input: {
  reservationId?: string
  guestId?: string
  paymentMethod: PaymentMethod
  earlyCheckout?: boolean
  markAsPaid?: boolean
  includeTax?: boolean
  billToSameAsGuest?: boolean
  billToName?: string | null
}): Promise<StayActionResult<{ invoiceId: string | null; invoicePreview?: InvoiceExportRow }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }
  if (!VALID_PAYMENT_METHODS.includes(input.paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }
  if (!input.reservationId && !input.guestId) {
    return { success: false, error: 'Specify a reservation or guest to check out.' }
  }

  const admin = createAdminClient()
  const includeTax = input.includeTax === true
  let reservation: {
    id: string
    hotel_id: string
    room_id: string | null
    guest_id: string | null
    guest_name: string
    nightly_rate: number | null
    weekly_rate: number | null
    monthly_rate: number | null
    rate_type: string | null
    total_amount: number | null
    amount_paid: number | null
    check_in: string
    check_out: string
    status: string | null
  } | null = null

  if (input.reservationId) {
    const { data } = await admin
      .from('reservations')
      .select('*')
      .eq('id', input.reservationId)
      .eq('hotel_id', profile.hotel_id)
      .maybeSingle()
    reservation = data
  } else if (input.guestId) {
    const { data } = await admin
      .from('reservations')
      .select('*')
      .eq('guest_id', input.guestId)
      .eq('hotel_id', profile.hotel_id)
      .in('status', [...OCCUPYING_STATUSES])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    reservation = data
  }

  const today = todayISO()

  // Legacy guest without reservation — create checkout record on the fly
  if (!reservation && input.guestId) {
    const { data: guest } = await admin
      .from('guests')
      .select('*')
      .eq('id', input.guestId)
      .eq('hotel_id', profile.hotel_id)
      .maybeSingle()

    if (!guest?.room_id || !guest.check_in || !guest.check_out) {
      return { success: false, error: 'No active stay found for this guest.' }
    }
    if (guest.check_out < today && !input.earlyCheckout) {
      return { success: false, error: 'This stay has already ended.' }
    }

    const earlyCheckout = input.earlyCheckout === true && today < guest.check_out
    const departureCheckOut = earlyCheckout ? today : guest.check_out
    if (departureCheckOut <= guest.check_in) {
      return { success: false, error: 'Check-out must be after check-in.' }
    }

    const nightlyRate = await getRoomNightlyRate(admin, guest.room_id)
    const { data: roomMeta } = await admin
      .from('rooms')
      .select('room_categories(name)')
      .eq('id', guest.room_id)
      .maybeSingle()
    const roomCat = roomMeta?.room_categories as { name?: string } | null
    const roomCategoryName = roomCat?.name?.trim() || null
    const billTo = resolveBillToName({
      guestName: guest.name,
      billToSameAsGuest: input.billToSameAsGuest,
      billToName: input.billToName,
    })
    if (!billTo.ok) {
      return { success: false, error: billTo.error }
    }
    // Bill the full booked stay; early checkout does not cut unused nights.
    const { taxes: roomTaxes, rates } = await computeCheckoutTaxes(
      admin,
      profile.hotel_id,
      guest.check_in,
      guest.check_out,
      guest.room_id,
      'nightly',
      nightlyRate,
      null,
      null,
      guest.check_out,
      includeTax,
    )
    const { taxes, folioCharges, folioSubtotal } = await prepareCheckoutTaxesWithFolio(
      admin,
      profile.hotel_id,
      guest.id,
      null,
      roomTaxes,
      includeTax,
      rates,
    )
    const now = new Date().toISOString()
    const paidNow = input.markAsPaid !== false
    const dueAt = paidNow
      ? now
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const checkoutPayment = buildCheckoutInvoicePaymentState({
      invoiceTotal: taxes.total,
      priorDeposit: 0,
      paidNow,
    })

    const { data: newRes } = await admin
      .from('reservations')
      .insert({
        hotel_id: profile.hotel_id,
        room_id: guest.room_id,
        guest_id: guest.id,
        guest_name: guest.name,
        check_in: guest.check_in,
        check_out: departureCheckOut,
        status: 'checked_out',
        channel: 'walk_in',
        nightly_rate: nightlyRate,
        total_amount: taxes.total,
        amount_paid: checkoutPayment.amountPaid,
        payment_status: checkoutPayment.paymentStatus,
        payment_method: input.paymentMethod,
        created_by: userId,
      })
      .select('id')
      .single()

    const invoiceNumber = await allocateInvoiceNumber(profile.hotel_id)
    const { data: invoiceRow } = await admin
      .from('invoices')
      .insert({
        hotel_id: profile.hotel_id,
        reservation_id: newRes?.id ?? null,
        guest_id: guest.id,
        guest_name: guest.name,
        bill_to_name: billTo.value,
        room_category_name: roomCategoryName,
        invoice_number: invoiceNumber,
        subtotal: taxes.subtotal,
        nhil_amount: taxes.nhil,
        getfund_amount: taxes.getfund,
        covid_levy_amount: taxes.covid,
        vat_amount: taxes.vat,
        elevy_amount: taxes.elevy,
        tourism_levy_amount: taxes.tourism,
        tax_snapshot: taxSnapshotFromRates(rates),
        guest_tax_id: resolveInvoiceTaxId(input.includeTax === true),
        total_amount: taxes.total,
        payment_method: input.paymentMethod,
        payment_status: checkoutPayment.paymentStatus,
        amount_paid: checkoutPayment.amountPaid,
        billing_period_start: guest.check_in,
        billing_period_end: guest.check_out,
        issued_at: now,
        due_at: dueAt,
        paid_at: checkoutPayment.paymentStatus === 'paid' ? now : null,
      })
      .select('id')
      .single()

    if (invoiceRow?.id && folioCharges.length) {
      await linkFolioChargesToInvoice(
        admin,
        folioCharges.map((c) => c.id),
        invoiceRow.id,
      )
    }

    if (invoiceRow?.id && newRes?.id) {
      await finalizeReservationCheckoutPayment(admin, {
        reservationId: newRes.id,
        invoiceId: invoiceRow.id,
        hotelId: profile.hotel_id,
        guestId: guest.id,
        invoiceTotal: taxes.total,
        priorDeposit: 0,
        paidNow,
        paymentMethod: input.paymentMethod,
        now,
      })
    }

    await admin
      .from('guests')
      .update({
        check_out: departureCheckOut,
        room_id: null,
        token: null,
        token_expires_at: new Date().toISOString(),
      })
      .eq('id', guest.id)

    if (guest.room_id) {
      const { data: roomBeforeCheckout } = await admin
        .from('rooms')
        .select('number, status')
        .eq('id', guest.room_id)
        .maybeSingle()

      await admin
        .from('rooms')
        .update({ status: 'cleaning', updated_by: userId, updated_at: now })
        .eq('id', guest.room_id)

      if (roomBeforeCheckout && roomBeforeCheckout.status !== 'cleaning') {
        void logRoomStatusChange({
          hotelId: profile.hotel_id,
          actorId: userId,
          actorName: profile.name,
          roomId: guest.room_id,
          roomNumber: roomBeforeCheckout.number,
          from: roomBeforeCheckout.status ?? 'available',
          to: 'cleaning',
          reason: earlyCheckout ? 'early-checkout' : 'check-out',
        })
      }

      const taskCreated = await createPostCheckoutCleanTask(admin, {
        hotelId: profile.hotel_id,
        roomId: guest.room_id,
        guestName: guest.name,
        createdBy: userId,
      })
      if (!taskCreated) {
        void writeAuditLog({
          hotelId: profile.hotel_id,
          actorId: userId,
          actorName: profile.name,
          entityType: 'room',
          entityId: guest.room_id,
          action: 'housekeeping_task_failed',
          summary: `Checkout clean task was not created for ${guest.name}`,
        })
      }
    }

    revalidateStayViews()

    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: userId,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: newRes?.id ?? null,
      action: 'checked_out',
      summary: `${guest.name} checked out (legacy guest record) — ${input.paymentMethod.replace(/_/g, ' ')}${folioSubtotal > 0 ? ` (+₵${folioSubtotal} folio)` : ''}`,
    })

    return { success: true, data: { invoiceId: invoiceRow?.id ?? null } }
  }

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (canCheckOut(reservation.status)) {
    const begin = await beginCheckoutStay(reservation.id)
    if (!begin.success) return begin
  } else if (reservation.status !== 'checkout_in_progress') {
    return { success: false, error: 'Only checked-in stays can be checked out.' }
  }

  return completeCheckoutStay({
    reservationId: reservation.id,
    paymentMethod: input.paymentMethod,
    earlyCheckout: input.earlyCheckout,
    includeTax,
    billToSameAsGuest: input.billToSameAsGuest,
    billToName: input.billToName,
    payFullBalance: input.markAsPaid !== false,
  })
}

export async function recordWalkoutStay(
  reservationId: string,
  input?: {
    paymentMethod?: PaymentMethod
    earlyCheckout?: boolean
    includeTax?: boolean
    billToSameAsGuest?: boolean
    billToName?: string | null
  },
): Promise<StayActionResult<{ invoiceId: string | null }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const paymentMethod = input?.paymentMethod ?? 'cash'
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const walkoutAllowed = ['checked_in', 'overstay', 'checkout_in_progress', 'dispute_hold']
  if (!walkoutAllowed.includes(reservation.status ?? '')) {
    return { success: false, error: 'Walkout is only available for in-house stays.' }
  }

  return executeStayCheckout(admin, {
    reservation,
    profile: { ...profile, hotel_id: profile.hotel_id },
    userId,
    paymentMethod,
    earlyCheckout: input?.earlyCheckout,
    includeTax: input?.includeTax === true,
    billToSameAsGuest: input?.billToSameAsGuest,
    billToName: input?.billToName,
    departureStatus: 'walkout',
  })
}

/**
 * One-shot emergency release of an occupying stay + lightweight gap stay on the same room.
 * Spec: docs/specs/2026-09-emergency-checkout-gap-stay.md
 */
export async function emergencyCheckoutWithGapStay(input: unknown): Promise<
  StayActionResult<{
    releasedReservationId: string
    releasedInvoiceId: string | null
    gapReservationId: string
    gapGuestId: string
    gapInvoiceId: string | null
    loginUrl: string
    token: string
    portalPin: string
  }>
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = emergencyCheckoutGapSchema.safeParse(input)
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? 'Invalid emergency checkout details.',
    }
  }

  const emergencyReason = requireAuditReason(
    parsed.data.reason,
    'Add a short reason for the emergency checkout.',
  )
  if (!emergencyReason.ok) return { success: false, error: emergencyReason.error }

  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Only owners and managers can run emergency checkout.' }
  }

  const paymentMethod = parsed.data.paymentMethod ?? 'cash'
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }

  const admin = createAdminClient()
  const { data: hotelTzRow } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotelTzRow?.timezone))

  const gapDates = resolveEmergencyGapCheckOut(today, parsed.data.gapCheckOut)
  if (!gapDates.ok) return { success: false, error: gapDates.error }

  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (!reservation.room_id) return { success: false, error: 'Reservation has no room assigned.' }

  const releaseAllowed = ['checked_in', 'overstay', 'checkout_in_progress', 'dispute_hold']
  if (!releaseAllowed.includes(reservation.status ?? '')) {
    return { success: false, error: 'Emergency checkout is only available for in-house stays.' }
  }

  const roomId = reservation.room_id
  const departingName = reservation.guest_name

  // Departing: walkout (balance left due) + early departure date; full booked stay still charged.
  const released = await executeStayCheckout(admin, {
    reservation,
    profile: { ...profile, hotel_id: profile.hotel_id },
    userId,
    paymentMethod,
    earlyCheckout: true,
    skipTurnover: true,
    includeTax: parsed.data.includeTax === true,
    departureStatus: 'walkout',
  })
  if (!released.success) {
    return { success: false, error: released.error ?? 'Could not release the departing stay.' }
  }

  const checkIn = today
  const checkOut = gapDates.checkOut
  const roomRates = await getRoomRates(admin, roomId)
  const nightlyRate =
    parsed.data.gapNightlyRate != null ? Number(parsed.data.gapNightlyRate) : roomRates.nightlyRate
  const total = calculateStayTotal('nightly', checkIn, checkOut, nightlyRate, roomRates.monthlyRate, roomRates.weeklyRate)

  const { data: gapReservation, error: gapInsertError } = await admin
    .from('reservations')
    .insert({
      hotel_id: profile.hotel_id,
      room_id: roomId,
      guest_name: parsed.data.gapName.trim(),
      check_in: checkIn,
      check_out: checkOut,
      status: 'inquiry',
      channel: 'emergency_gap' as ReservationChannel,
      rate_type: 'nightly',
      nightly_rate: nightlyRate,
      weekly_rate: roomRates.weeklyRate,
      monthly_rate: roomRates.monthlyRate,
      annual_rate: roomRates.annualRate,
      total_amount: total,
      created_by: userId,
    })
    .select('id')
    .single()

  if (gapInsertError || !gapReservation) {
    return {
      success: false,
      error:
        gapInsertError?.message ??
        `Departing guest released, but gap stay could not be created. Walk in ${parsed.data.gapName.trim()} manually.`,
    }
  }

  const confirmed = await transitionReservation({
    reservationId: gapReservation.id,
    hotelId: profile.hotel_id,
    toStatus: 'confirmed',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      emergencyGap: true,
      releasedReservationId: reservation.id,
      suppressGuestNotify: true,
    },
  })
  if (!confirmed.success) {
    await admin.from('reservations').delete().eq('id', gapReservation.id)
    return {
      success: false,
      error:
        confirmed.error ??
        `Departing guest released, but gap stay could not be confirmed. Walk in ${parsed.data.gapName.trim()} manually.`,
    }
  }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: gapReservation.id,
    action: 'created',
    summary: `Emergency gap stay for ${parsed.data.gapName.trim()} after releasing ${departingName} (${checkIn} → ${checkOut})`,
  })

  const checkInResult = await checkInStay(
    gapReservation.id,
    {
      phone: parsed.data.gapPhone,
      email: parsed.data.gapEmail,
      guestName: parsed.data.gapName.trim(),
      idDocumentType: parsed.data.idDocumentType,
      idDocumentNumber: parsed.data.idDocumentNumber,
      idDocumentCountry: parsed.data.idDocumentCountry,
      includeTax: parsed.data.includeTax === true,
    },
    { quiet: true },
  )

  if (!checkInResult.success || !checkInResult.data) {
    return {
      success: false,
      error: checkInResult.success
        ? `Departing guest released and gap booking created, but check-in failed. Finish check-in on the gap stay.`
        : `${checkInResult.error} (Departing guest was released; finish the gap stay manually.)`,
    }
  }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'emergency_checkout',
    summary: `Emergency checkout: released ${departingName}; gap stay ${parsed.data.gapName.trim()} in room — ${emergencyReason.reason}`,
    details: {
      releasedReservationId: reservation.id,
      gapReservationId: gapReservation.id,
      reason: emergencyReason.reason,
      actorRole: profile.role,
    },
  })

  return {
    success: true,
    data: {
      releasedReservationId: reservation.id,
      releasedInvoiceId: released.data?.invoiceId ?? null,
      gapReservationId: gapReservation.id,
      gapGuestId: checkInResult.data.guestId,
      gapInvoiceId: checkInResult.data.invoiceId ?? null,
      loginUrl: checkInResult.data.loginUrl,
      token: checkInResult.data.token,
      portalPin: checkInResult.data.portalPin,
    },
  }
}

export async function approveLateCheckout(
  reservationId: string,
  input?: { approvedUntil?: string; note?: string },
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, status, guest_name, check_out')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'overstay' && reservation.status !== 'checked_in') {
    return { success: false, error: 'Late checkout approval applies to in-house stays only.' }
  }

  const lateReason = requireAuditReason(input?.note, 'Add a short reason for the late checkout.')
  if (!lateReason.ok) return { success: false, error: lateReason.error }

  const approvedUntil = input?.approvedUntil?.trim() || LATE_CHECKOUT_END_OF_DAY
  if (lateCheckoutUntilMinutes(approvedUntil) == null) {
    return { success: false, error: 'Enter a same-day time like 2:00 PM, or leave it blank for the end of today.' }
  }

  const result = await appendReservationEvent({
    reservationId: reservation.id,
    hotelId: reservation.hotel_id,
    eventType: 'late_checkout_approved',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      approvedUntil,
      note: lateReason.reason,
    },
  })

  if (!result.success) {
    return { success: false, error: result.error ?? 'Could not approve late checkout.' }
  }

  revalidateStayViews()
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'late_checkout_approved',
    summary: `${reservation.guest_name}: late checkout approved until ${approvedUntil} — ${lateReason.reason}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        guestName: reservation.guest_name,
        reservationId: reservation.id,
      }),
      reason: lateReason.reason,
    },
  })

  return { success: true }
}

export async function extendStay(
  reservationId: string,
  newCheckOut: string,
): Promise<
  StayActionResult<{
    invoiceId: string | null
    invoicePreview?: InvoiceExportRow
    balanceDue: number
    invoiceError?: string
  }>
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (!canExtendStay(reservation.status)) {
    return { success: false, error: 'Only in-house stays can be extended.' }
  }
  if (!isIsoDateString(newCheckOut)) {
    return { success: false, error: 'Enter a valid check-out date.' }
  }
  if (newCheckOut <= reservation.check_out) {
    return { success: false, error: 'New check-out must be after the current check-out date.' }
  }
  if (!reservation.room_id) return { success: false, error: 'No room on this stay.' }

  if (
    await roomHasClash(
      admin,
      profile.hotel_id,
      reservation.room_id,
      reservation.check_in,
      newCheckOut,
      { excludeReservationId: reservationId, excludeGuestId: reservation.guest_id ?? undefined },
    )
  ) {
    const suggestions = await findAvailableRooms(
      admin,
      profile.hotel_id,
      reservation.check_in,
      newCheckOut,
      { excludeReservationId: reservationId, excludeGuestId: reservation.guest_id ?? undefined },
    )
    return {
      success: false,
      error: 'Room is booked for the extended dates.',
      suggestions,
    }
  }

  const rateType = (reservation.rate_type ?? 'nightly') as RateType
  const roomRates = await getRoomRates(admin, reservation.room_id)
  const nightlyRate =
    reservation.nightly_rate != null ? Number(reservation.nightly_rate) : roomRates.nightlyRate
  const weeklyRate =
    reservation.weekly_rate != null ? Number(reservation.weekly_rate) : roomRates.weeklyRate
  const monthlyRate =
    reservation.monthly_rate != null ? Number(reservation.monthly_rate) : roomRates.monthlyRate
  const annualRate =
    reservation.annual_rate != null ? Number(reservation.annual_rate) : roomRates.annualRate
  let total: number
  try {
    total = calculateStayTotal(
      rateType,
      reservation.check_in,
      newCheckOut,
      nightlyRate,
      monthlyRate,
      weeklyRate,
      annualRate,
    )
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) {
      return { success: false, error: error.message }
    }
    throw error
  }
  const tokenExpiresAt = tokenExpiryISO(newCheckOut)

  const { data: hotel } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotel?.timezone))
  const nextStatus = statusAfterStayExtension(newCheckOut, today)
  const previousStatus = reservation.status
  const extensionPayload = {
    old_check_out: reservation.check_out,
    new_check_out: newCheckOut,
    from_status: previousStatus,
    to_status: nextStatus,
  }

  if (stayExtensionChangesStatus(previousStatus, nextStatus)) {
    const toStatus = asReservationStatus(nextStatus)
    if (!toStatus) {
      return { success: false, error: 'Could not restore stay status.' }
    }
    const transitioned = await transitionReservation({
      reservationId,
      hotelId: profile.hotel_id,
      toStatus,
      actorId: profile.id,
      actorRole: normalizeActorRole(profile.role),
      eventType: 'stay_extended',
      payload: extensionPayload,
    })
    if (!transitioned.success) {
      return { success: false, error: transitioned.error ?? 'Could not restore in-house status.' }
    }
  }

  const { error: extendReservationError } = await admin
    .from('reservations')
    .update({
      check_out: newCheckOut,
      total_amount: total,
    })
    .eq('id', reservationId)
  if (extendReservationError) {
    return { success: false, error: `Could not update the extended stay: ${extendReservationError.message}` }
  }

  await reverseOverstayChargeOnExtend(admin, {
    hotelId: profile.hotel_id,
    reservationId,
    guestId: reservation.guest_id,
    actorId: profile.id,
  })

  await refreshPreCheckoutPaymentStatus(admin, reservationId)

  const paymentMethod = (
    reservation.payment_method && VALID_PAYMENT_METHODS.includes(reservation.payment_method as PaymentMethod)
      ? reservation.payment_method
      : 'cash'
  ) as PaymentMethod
  let invoiceId: string | null = null
  let invoicePreview: InvoiceExportRow | undefined
  let invoiceError: string | undefined
  let balanceDue = invoiceBalanceDue(total, Number(reservation.amount_paid ?? 0))
  let roomNumber: string | null = null
  try {
    let guestPhone: string | null = null
    if (reservation.guest_id) {
      const { data: guestRow } = await admin
        .from('guests')
        .select('phone')
        .eq('id', reservation.guest_id)
        .maybeSingle()
      guestPhone = guestRow?.phone?.trim() ?? null
    }
    const { data: roomRow } = await admin
      .from('rooms')
      .select('number')
      .eq('id', reservation.room_id)
      .maybeSingle()
    roomNumber = roomRow?.number ?? null

    const issued = await issueStayExtensionInvoice(admin, {
      reservation: {
        ...reservation,
        check_out: newCheckOut,
        total_amount: total,
      },
      previousCheckOut: reservation.check_out,
      paymentMethod,
      guestPhone,
      roomNumber,
    })
    invoiceId = issued.collectInvoiceId
    invoicePreview =
      issued.collectInvoiceId === issued.invoiceId ? issued.invoicePreview : undefined
    balanceDue = issued.stayTotals.balance
  } catch (err) {
    invoiceError = err instanceof Error ? err.message : 'Could not issue the extension invoice.'
    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: reservationId,
      action: 'invoice_failed',
      summary: `Stay extension invoice failed for ${reservation.guest_name}: ${invoiceError}`,
    })
  }

  if (reservation.guest_id) {
    await admin
      .from('guests')
      .update({ check_out: newCheckOut, token_expires_at: tokenExpiresAt })
      .eq('id', reservation.guest_id)

    void updateGuestAccessValidity({
      hotelId: profile.hotel_id,
      guestId: reservation.guest_id,
      reservationId,
      checkIn: reservation.check_in,
      checkOut: newCheckOut,
    })
  }

  if (!stayExtensionChangesStatus(previousStatus, nextStatus)) {
    await appendReservationEvent({
      reservationId,
      hotelId: profile.hotel_id,
      eventType: 'stay_extended',
      actorId: profile.id,
      actorRole: normalizeActorRole(profile.role),
      payload: extensionPayload,
    })
  }

  revalidateStayViews()

  const previousTotal = Number(reservation.total_amount ?? 0)
  const extendDetails = moneyAuditContext({
    actorRole: profile.role,
    guestName: reservation.guest_name,
    roomNumber,
    reservationId,
  })
  putAmountChange(extendDetails, 'total', previousTotal, total)
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'extended',
    summary: `${reservation.guest_name}: stay extended ${reservation.check_out} → ${newCheckOut} (${formatGhs(previousTotal)} → ${formatGhs(total)})`,
    details: extendDetails,
  })

  return {
    success: true,
    data: { invoiceId, invoicePreview, balanceDue, invoiceError },
  }
}

/** Reception submits intent only; this action never changes dates or billing. */
export async function requestStayReduction(
  reservationId: string,
  newCheckOut: string,
): Promise<StayActionResult<{ requestEventId: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayShortenRequestInputSchema.safeParse({ reservationId, newCheckOut })
  if (!parsed.success) return { success: false, error: 'Enter a valid reservation and check-out date.' }
  if (!isIsoDateString(parsed.data.newCheckOut)) {
    return { success: false, error: 'Enter a valid check-out date.' }
  }

  const { profile } = await requireManager()
  if (!profile?.hotel_id || profile.role !== 'receptionist') {
    return { success: false, error: 'Only receptionists can request a stay shortening.' }
  }

  const admin = createAdminClient()
  const { data: reservation, error: reservationError } = await admin
    .from('reservations')
    .select('check_in, check_out, room_id, status')
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()
  if (reservationError || !reservation) return { success: false, error: 'Reservation not found.' }

  const { data: hotel } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotel?.timezone))
  if (!canReduceStay(reservation.status, reservation.check_out, today, reservation.check_in)) {
    return { success: false, error: 'This stay has no unused nights to return.' }
  }
  if (!reservation.room_id) return { success: false, error: 'No room is assigned to this stay.' }
  if (parsed.data.newCheckOut < minReduceCheckOut(today, reservation.check_in)) {
    return { success: false, error: 'Same-day departure is checkout, not a shorter stay.' }
  }
  if (parsed.data.newCheckOut >= reservation.check_out || parsed.data.newCheckOut <= reservation.check_in) {
    return { success: false, error: 'New check-out must be after check-in and before the current check-out date.' }
  }

  const approvalEvents = await getStayShortenApprovalEvents(admin, profile.hotel_id, parsed.data.reservationId)
  if (approvalEvents.error) return { success: false, error: 'Could not check existing approval requests.' }
  if (findPendingStayShortenRequest(approvalEvents.events)) {
    return { success: false, error: 'A stay-shortening request is already awaiting a manager decision.' }
  }

  const logged = await appendReservationEvent({
    reservationId: parsed.data.reservationId,
    hotelId: profile.hotel_id,
    eventType: STAY_SHORTEN_REQUESTED_EVENT,
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      current_check_out: reservation.check_out,
      requested_check_out: parsed.data.newCheckOut,
    },
  })
  if (!logged.success || !logged.eventId) {
    return { success: false, error: logged.error ?? 'Could not submit the approval request.' }
  }

  revalidateStayViews()
  return { success: true, data: { requestEventId: logged.eventId } }
}

/** Read-only UI state for the currently selected stay; RLS scopes the event read to the hotel. */
export async function getPendingStayReductionRequest(
  reservationId: string,
): Promise<StayActionResult<{
  eventId: string
  requestedCheckOut: string
  currentCheckOut: string
  requestedAt: string
  requestedByMe: boolean
} | null>> {
  const parsed = z.string().uuid().safeParse(reservationId)
  if (!parsed.success) return { success: false, error: 'Invalid reservation.' }
  const { supabase, profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const { data, error } = await supabase
    .from('reservation_events')
    .select('id, event_type, actor_id, payload, created_at')
    .eq('hotel_id', profile.hotel_id)
    .eq('reservation_id', parsed.data)
    .in('event_type', [
      STAY_SHORTEN_REQUESTED_EVENT,
      STAY_SHORTEN_APPROVED_EVENT,
      STAY_SHORTEN_REJECTED_EVENT,
      STAY_SHORTEN_CANCELLED_EVENT,
    ])
  if (error) return { success: false, error: 'Could not load the approval request.' }

  const pending = findPendingStayShortenRequest((data ?? []) as StayShortenApprovalEvent[])
  return {
    success: true,
    data: pending
      ? {
          eventId: pending.eventId,
          requestedCheckOut: pending.requestedCheckOut,
          currentCheckOut: pending.currentCheckOut,
          requestedAt: pending.requestedAt,
          requestedByMe: pending.requestedBy === profile.id,
        }
      : null,
  }
}

/** A receptionist may withdraw only the request they created. */
export async function cancelStayReductionRequest(
  reservationId: string,
  requestEventId: string,
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayShortenDecisionInputSchema.safeParse({ reservationId, requestEventId })
  if (!parsed.success) return { success: false, error: 'Invalid stay-shortening request.' }

  const { profile } = await requireManager()
  if (!profile?.hotel_id || profile.role !== 'receptionist') {
    return { success: false, error: 'Only the requesting receptionist can cancel this request.' }
  }
  const admin = createAdminClient()
  const approvalEvents = await getStayShortenApprovalEvents(admin, profile.hotel_id, parsed.data.reservationId)
  const pending = findPendingStayShortenRequest(approvalEvents.events)
  if (approvalEvents.error || !pending || pending.eventId !== parsed.data.requestEventId || pending.requestedBy !== profile.id) {
    return { success: false, error: 'This approval request is no longer pending.' }
  }

  const logged = await appendReservationEvent({
    reservationId: parsed.data.reservationId,
    hotelId: profile.hotel_id,
    eventType: STAY_SHORTEN_CANCELLED_EVENT,
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: { request_event_id: pending.eventId, requested_check_out: pending.requestedCheckOut },
  })
  if (!logged.success) return { success: false, error: logged.error ?? 'Could not cancel the approval request.' }
  revalidateStayViews()
  return { success: true }
}

export async function approveStayReductionRequest(
  reservationId: string,
  requestEventId: string,
): Promise<StayActionResult<{
  invoiceId: string | null
  invoicePreview?: InvoiceExportRow
  balanceDue: number
  creditAmount: number
  invoiceError?: string
}>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayShortenDecisionInputSchema.safeParse({ reservationId, requestEventId })
  if (!parsed.success) return { success: false, error: 'Invalid stay-shortening request.' }
  const { profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Only managers or owners can approve a stay shortening.' }
  }

  const admin = createAdminClient()
  const approvalEvents = await getStayShortenApprovalEvents(admin, profile.hotel_id, parsed.data.reservationId)
  const pending = findPendingStayShortenRequest(approvalEvents.events)
  if (approvalEvents.error || !pending || pending.eventId !== parsed.data.requestEventId) {
    return { success: false, error: 'This approval request is no longer pending.' }
  }
  const requestPayload = stayShortenRequestPayloadSchema.safeParse(
    approvalEvents.events.find((event) => event.id === pending.eventId)?.payload,
  )
  if (!requestPayload.success) return { success: false, error: 'The stored approval request is invalid.' }

  const { data: reservation } = await admin
    .from('reservations')
    .select('check_out')
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()
  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.check_out !== requestPayload.data.current_check_out) {
    return { success: false, error: 'The stay changed after this request. Ask reception to submit a new request.' }
  }

  const shortened = await reduceStay(
    parsed.data.reservationId,
    requestPayload.data.requested_check_out,
    pending.eventId,
  )
  if (!shortened.success) return shortened

  const logged = await appendReservationEvent({
    reservationId: parsed.data.reservationId,
    hotelId: profile.hotel_id,
    eventType: STAY_SHORTEN_APPROVED_EVENT,
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: { request_event_id: pending.eventId, requested_check_out: pending.requestedCheckOut },
  })
  if (!logged.success) {
    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: parsed.data.reservationId,
      action: 'stay_shorten_approval_log_failed',
      summary: `Stay shortening completed but approval audit logging failed: ${logged.error ?? 'unknown error'}`,
    })
  }
  return shortened
}

export async function rejectStayReductionRequest(
  reservationId: string,
  requestEventId: string,
  reason: string,
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayShortenRejectionInputSchema.safeParse({ reservationId, requestEventId, reason })
  if (!parsed.success) return { success: false, error: 'Provide a rejection reason of at least 3 characters.' }
  const { profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Only managers or owners can reject a stay shortening.' }
  }
  const admin = createAdminClient()
  const approvalEvents = await getStayShortenApprovalEvents(admin, profile.hotel_id, parsed.data.reservationId)
  const pending = findPendingStayShortenRequest(approvalEvents.events)
  if (approvalEvents.error || !pending || pending.eventId !== parsed.data.requestEventId) {
    return { success: false, error: 'This approval request is no longer pending.' }
  }

  const logged = await appendReservationEvent({
    reservationId: parsed.data.reservationId,
    hotelId: profile.hotel_id,
    eventType: STAY_SHORTEN_REJECTED_EVENT,
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      request_event_id: pending.eventId,
      requested_check_out: pending.requestedCheckOut,
      reason: parsed.data.reason,
    },
  })
  if (!logged.success) return { success: false, error: logged.error ?? 'Could not reject the approval request.' }
  revalidateStayViews()
  return { success: true }
}

export async function reduceStay(
  reservationId: string,
  newCheckOut: string,
  approvedRequestEventId?: string,
): Promise<
  StayActionResult<{
    invoiceId: string | null
    invoicePreview?: InvoiceExportRow
    balanceDue: number
    creditAmount: number
    invoiceError?: string
  }>
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayShortenRequestInputSchema.safeParse({ reservationId, newCheckOut })
  if (!parsed.success) return { success: false, error: 'Enter a valid reservation and check-out date.' }
  reservationId = parsed.data.reservationId
  newCheckOut = parsed.data.newCheckOut
  if (approvedRequestEventId && !z.string().uuid().safeParse(approvedRequestEventId).success) {
    return { success: false, error: 'Invalid stay-shortening approval.' }
  }

  const { profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const approvalEvents = await getStayShortenApprovalEvents(admin, profile.hotel_id, reservationId)
  if (approvalEvents.error) return { success: false, error: 'Could not check stay-shortening approvals.' }
  const pendingApproval = findPendingStayShortenRequest(approvalEvents.events)
  if (approvedRequestEventId && pendingApproval?.eventId !== approvedRequestEventId) {
    return { success: false, error: 'This stay-shortening request is no longer pending.' }
  }
  if (!approvedRequestEventId && pendingApproval) {
    return {
      success: false,
      error: 'A receptionist request is awaiting a decision. Approve or reject it before shortening this stay.',
    }
  }

  const { data: hotel } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotel?.timezone))

  if (!canReduceStay(reservation.status, reservation.check_out, today, reservation.check_in)) {
    return { success: false, error: 'This stay has no unused nights to return.' }
  }
  if (!isIsoDateString(newCheckOut)) {
    return { success: false, error: 'Enter a valid check-out date.' }
  }
  if (!reservation.room_id) return { success: false, error: 'No room on this stay.' }
  const minOut = minReduceCheckOut(today, reservation.check_in)
  if (newCheckOut < minOut) {
    return { success: false, error: 'Same-day departure is checkout, not a shorter stay.' }
  }
  if (newCheckOut >= reservation.check_out) {
    return { success: false, error: 'New check-out must be before the current check-out date.' }
  }
  if (newCheckOut <= reservation.check_in) {
    return { success: false, error: 'Check-out must be after check-in.' }
  }

  const rateType = (reservation.rate_type ?? 'nightly') as RateType
  const roomRates = await getRoomRates(admin, reservation.room_id)
  const nightlyRate =
    reservation.nightly_rate != null ? Number(reservation.nightly_rate) : roomRates.nightlyRate
  const weeklyRate =
    reservation.weekly_rate != null ? Number(reservation.weekly_rate) : roomRates.weeklyRate
  const monthlyRate =
    reservation.monthly_rate != null ? Number(reservation.monthly_rate) : roomRates.monthlyRate
  const annualRate =
    reservation.annual_rate != null ? Number(reservation.annual_rate) : roomRates.annualRate
  let total: number
  try {
    total = calculateStayTotal(
      rateType,
      reservation.check_in,
      newCheckOut,
      nightlyRate,
      monthlyRate,
      weeklyRate,
      annualRate,
    )
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) {
      return { success: false, error: error.message }
    }
    throw error
  }
  const tokenExpiresAt = tokenExpiryISO(newCheckOut)
  const previousStatus = reservation.status
  const shortenPayload = {
    old_check_out: reservation.check_out,
    new_check_out: newCheckOut,
    from_status: previousStatus,
    to_status: 'checked_in',
  }

  if (previousStatus === 'checkout_in_progress') {
    const transitioned = await transitionReservation({
      reservationId,
      hotelId: profile.hotel_id,
      toStatus: 'checked_in',
      actorId: profile.id,
      actorRole: normalizeActorRole(profile.role),
      eventType: 'stay_shortened',
      payload: shortenPayload,
    })
    if (!transitioned.success) {
      return { success: false, error: transitioned.error ?? 'Could not restore in-house status.' }
    }
  }

  // Compare the original checkout too: this is the concurrency guard for a
  // manager approval racing another stay-date change or another approval.
  const { data: reducedReservation, error: reduceReservationError } = await admin
    .from('reservations')
    .update({
      check_out: newCheckOut,
      total_amount: total,
    })
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .eq('check_out', reservation.check_out)
    .select('id')
    .maybeSingle()
  if (!reducedReservation) {
    return {
      success: false,
      error: reduceReservationError
        ? `Could not update the shortened stay: ${reduceReservationError.message}`
        : 'This stay changed before it could be shortened. Refresh and try again.',
    }
  }

  await refreshPreCheckoutPaymentStatus(admin, reservationId)

  const paymentMethod = (
    reservation.payment_method && VALID_PAYMENT_METHODS.includes(reservation.payment_method as PaymentMethod)
      ? reservation.payment_method
      : 'cash'
  ) as PaymentMethod
  let invoiceId: string | null = null
  let invoicePreview: InvoiceExportRow | undefined
  let invoiceError: string | undefined
  let balanceDue = invoiceBalanceDue(total, Number(reservation.amount_paid ?? 0))
  let creditAmount = stayCreditAfterShorten(total, Number(reservation.amount_paid ?? 0))
  let roomNumber: string | null = null
  try {
    let guestPhone: string | null = null
    if (reservation.guest_id) {
      const { data: guestRow } = await admin
        .from('guests')
        .select('phone')
        .eq('id', reservation.guest_id)
        .maybeSingle()
      guestPhone = guestRow?.phone?.trim() ?? null
    }
    if (reservation.room_id) {
      const { data: roomRow } = await admin
        .from('rooms')
        .select('number')
        .eq('id', reservation.room_id)
        .maybeSingle()
      roomNumber = roomRow?.number ?? null
    }

    const issued = await shortenStayInvoicesLifo(admin, {
      reservation: {
        ...reservation,
        check_out: newCheckOut,
        total_amount: total,
      },
      newCheckOut,
      paymentMethod,
      guestPhone,
      roomNumber,
    })
    invoiceId = issued.invoiceId
    invoicePreview = issued.invoicePreview
    balanceDue = issued.stayTotals.balance
    creditAmount = stayCreditAfterShorten(issued.stayTotals.total, issued.stayTotals.paid)

    const { data: refreshedReservation, error: totalCheckError } = await admin
      .from('reservations')
      .select('total_amount')
      .eq('id', reservationId)
      .eq('hotel_id', profile.hotel_id)
      .maybeSingle()
    if (totalCheckError || !refreshedReservation) {
      throw new Error(totalCheckError?.message ?? 'Could not verify the shortened stay total.')
    }
    if (Math.abs(Number(refreshedReservation.total_amount ?? 0) - issued.stayTotals.total) > 0.009) {
      throw new Error('Shortened stay total did not match the refreshed invoices.')
    }
  } catch (err) {
    invoiceError = err instanceof Error ? err.message : 'Could not update stay bills after shortening.'
    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: reservationId,
      action: 'invoice_failed',
      summary: `Stay shorten invoice update failed for ${reservation.guest_name}: ${invoiceError}`,
    })
    revalidateStayViews()
    return { success: false, error: invoiceError }
  }

  if (reservation.guest_id) {
    await admin
      .from('guests')
      .update({ check_out: newCheckOut, token_expires_at: tokenExpiresAt })
      .eq('id', reservation.guest_id)

    void updateGuestAccessValidity({
      hotelId: profile.hotel_id,
      guestId: reservation.guest_id,
      reservationId,
      checkIn: reservation.check_in,
      checkOut: newCheckOut,
    })
  }

  if (previousStatus !== 'checkout_in_progress') {
    await appendReservationEvent({
      reservationId,
      hotelId: profile.hotel_id,
      eventType: 'stay_shortened',
      actorId: profile.id,
      actorRole: normalizeActorRole(profile.role),
      payload: shortenPayload,
    })
  }

  revalidateStayViews()

  const previousTotal = Number(reservation.total_amount ?? 0)
  const shortenDetails = moneyAuditContext({
    actorRole: profile.role,
    guestName: reservation.guest_name,
    roomNumber,
    reservationId,
  })
  putAmountChange(shortenDetails, 'total', previousTotal, total)
  if (creditAmount > 0) shortenDetails.creditAmount = creditAmount
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'shortened',
    summary: `${reservation.guest_name}: stay shortened ${reservation.check_out} → ${newCheckOut} (${formatGhs(previousTotal)} → ${formatGhs(total)})`,
    details: shortenDetails,
  })

  return {
    success: true,
    data: { invoiceId, invoicePreview, balanceDue, creditAmount, invoiceError },
  }
}

export async function moveStayRoom(
  reservationId: string,
  newRoomId: string,
): Promise<StayActionResult<{ invoiceError?: string }>> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('*')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (!canMoveStayRoom(reservation.status)) {
    return { success: false, error: 'Only in-house stays can be moved.' }
  }
  if (reservation.room_id === newRoomId) {
    return { success: false, error: 'Guest is already in that room.' }
  }

  const window = occupancyWindowForCurrentStay(
    reservation.check_in,
    reservation.check_out,
    reservation.status,
  )

  if (
    await roomHasClash(
      admin,
      profile.hotel_id,
      newRoomId,
      window.checkIn,
      window.checkOut,
      { excludeReservationId: reservationId, excludeGuestId: reservation.guest_id ?? undefined },
    )
  ) {
    const suggestions = await findAvailableRooms(
      admin,
      profile.hotel_id,
      window.checkIn,
      window.checkOut,
      { excludeReservationId: reservationId, excludeGuestId: reservation.guest_id ?? undefined },
    )
    return {
      success: false,
      error: 'That room is not available for these dates.',
      suggestions,
    }
  }

  const oldRoomId = reservation.room_id
  const now = new Date().toISOString()

  const [{ data: oldRoom }, { data: newRoom }] = await Promise.all([
    oldRoomId
      ? admin.from('rooms').select('number, status, nightly_rate').eq('id', oldRoomId).maybeSingle()
      : Promise.resolve({ data: null }),
    admin.from('rooms').select('number, status, nightly_rate').eq('id', newRoomId).maybeSingle(),
  ])

  await admin.from('reservations').update({ room_id: newRoomId }).eq('id', reservationId)

  if (reservation.guest_id) {
    await admin.from('guests').update({ room_id: newRoomId }).eq('id', reservation.guest_id)

    void rematerializeGuestAccessForRoomMove({
      hotelId: profile.hotel_id,
      guestId: reservation.guest_id,
      reservationId,
      guestName: reservation.guest_name,
      newRoomId,
      checkIn: reservation.check_in,
      checkOut: reservation.check_out,
    })
  }

  if (oldRoomId) {
    await admin
      .from('rooms')
      .update({ status: 'cleaning', updated_by: userId, updated_at: now })
      .eq('id', oldRoomId)

    if (oldRoom && oldRoom.status !== 'cleaning') {
      void logRoomStatusChange({
        hotelId: profile.hotel_id,
        actorId: userId,
        actorName: profile.name,
        roomId: oldRoomId,
        roomNumber: oldRoom.number,
        from: oldRoom.status ?? 'available',
        to: 'cleaning',
        reason: 'guest moved',
      })
    }

    const taskCreated = await createPostCheckoutCleanTask(admin, {
      hotelId: profile.hotel_id,
      roomId: oldRoomId,
      guestName: reservation.guest_name,
      createdBy: userId,
      notes: `Guest moved out — ${reservation.guest_name}`,
    })
    if (!taskCreated) {
      void writeAuditLog({
        hotelId: profile.hotel_id,
        actorId: userId,
        actorName: profile.name,
        entityType: 'room',
        entityId: oldRoomId,
        action: 'housekeeping_task_failed',
        summary: `Move-out clean task was not created for ${reservation.guest_name}`,
      })
    }
  }

  await admin
    .from('rooms')
    .update({ status: 'occupied', updated_by: userId, updated_at: now })
    .eq('id', newRoomId)

  if (newRoom && newRoom.status !== 'occupied') {
    void logRoomStatusChange({
      hotelId: profile.hotel_id,
      actorId: userId,
      actorName: profile.name,
      roomId: newRoomId,
      roomNumber: newRoom.number,
      from: newRoom.status ?? 'available',
      to: 'occupied',
      reason: 'guest moved in',
    })
  }

  const paymentMethod = (
    reservation.payment_method && VALID_PAYMENT_METHODS.includes(reservation.payment_method as PaymentMethod)
      ? reservation.payment_method
      : 'cash'
  ) as PaymentMethod
  let invoiceError: string | undefined
  try {
    await createOrRefreshStayInvoice(admin, {
      reservation: { ...reservation, room_id: newRoomId },
      paymentMethod,
      markAsPaid: false,
      roomNumber: newRoom?.number ?? null,
      repriceIssued: true,
    })
  } catch (err) {
    invoiceError = err instanceof Error ? err.message : 'Could not update stay bills after the room move.'
    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: reservationId,
      action: 'invoice_failed',
      summary: `Room-move invoice refresh failed for ${reservation.guest_name}: ${invoiceError}`,
    })
  }

  revalidateStayViews()

  await appendReservationEvent({
    reservationId,
    hotelId: profile.hotel_id,
    eventType: 'room_moved',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      old_room_id: oldRoomId,
      new_room_id: newRoomId,
      moved_at: now,
    },
  })

  const moveDetails = moneyAuditContext({
    actorRole: profile.role,
    guestName: reservation.guest_name,
    roomNumber: newRoom?.number,
    reservationId,
  })
  const rateBefore = reservation.nightly_rate == null ? null : Number(reservation.nightly_rate)
  const rateAfter = newRoom?.nightly_rate == null ? null : Number(newRoom.nightly_rate)
  putAmountChange(moveDetails, 'nightly', rateBefore, rateAfter)
  const rateNote =
    rateBefore != null && rateAfter != null && rateBefore !== rateAfter
      ? ` (${formatGhs(rateBefore)} → ${formatGhs(rateAfter)} nightly)`
      : ''
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'room_moved',
    summary: `${reservation.guest_name}: Room ${oldRoom?.number ?? '?'} → ${newRoom?.number ?? '?'}${rateNote}`,
    details: moveDetails,
  })

  return { success: true, data: invoiceError ? { invoiceError } : undefined }
}

export async function markNoShow(
  reservationId: string,
  options?: {
    depositDisposition?: import('@/lib/billing/deposit-disposition').DepositDisposition
    reason?: string
  },
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { supabase, profile } = await requireManager()
  if (!profile?.hotel_id || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const noShowReason = requireAuditReason(options?.reason, 'Add a short reason for the no-show.')
  if (!noShowReason.ok) return { success: false, error: noShowReason.error }

  const { data: reservation } = await supabase
    .from('reservations')
    .select('id, status, check_in, guest_name, guest_id, hotel_id, amount_paid')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'confirmed' && reservation.status !== 'pre_arrival') {
    return { success: false, error: 'Only confirmed or pre-arrival reservations can be marked as no-show.' }
  }

  const admin = createAdminClient()
  const { validateReservationCancellation } = await import('@/lib/reservations/cancel-eligibility')
  const eligibility = await validateReservationCancellation(admin, {
    id: reservationId,
    status: reservation.status,
    guest_id: reservation.guest_id,
    hotel_id: reservation.hotel_id,
  })
  if (!eligibility.ok) return { success: false, error: eligibility.error }

  const {
    applyDepositDisposition,
    requiresDepositDisposition,
    validateDepositDispositionInput,
  } = await import('@/lib/billing/deposit-disposition')

  const amountPaid = Number(reservation.amount_paid ?? 0)
  const depositCheck = validateDepositDispositionInput(
    amountPaid,
    options?.depositDisposition,
    profile.role,
  )
  if (!depositCheck.ok) return { success: false, error: depositCheck.error }

  if (requiresDepositDisposition(amountPaid) && options?.depositDisposition) {
    const applied = await applyDepositDisposition(admin, {
      hotelId: reservation.hotel_id,
      reservationId,
      guestId: reservation.guest_id,
      guestName: reservation.guest_name,
      amountPaid,
      disposition: options.depositDisposition,
      reason: 'no_show',
      actorId: profile.id,
      actorName: profile.name ?? 'Staff',
      actorRole: profile.role,
    })
    if (!applied.ok) return { success: false, error: applied.error }
  }

  const { data: hotelPolicy } = await admin
    .from('hotels')
    .select('no_show_charge_policy, no_show_hold_room')
    .eq('id', reservation.hotel_id)
    .maybeSingle()

  const noShow = await transitionReservation({
    reservationId,
    hotelId: reservation.hotel_id,
    toStatus: 'no_show',
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      amountPaid,
      policy: hotelPolicy?.no_show_charge_policy ?? 'one_night',
      holdRoom: hotelPolicy?.no_show_hold_room ?? false,
    },
  })
  if (!noShow.success) {
    return { success: false, error: noShow.error ?? 'Could not mark no-show.' }
  }

  if (reservation.guest_id) {
    await admin
      .from('guests')
      .update({
        token: null,
        token_expires_at: new Date().toISOString(),
      })
      .eq('id', reservation.guest_id)
      .eq('hotel_id', reservation.hotel_id)
  }

  revalidateStayViews()

  void writeAuditLog({
    hotelId: profile.hotel_id!,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'no_show',
    summary: `${reservation.guest_name}: marked no-show (arrival ${reservation.check_in}) — ${noShowReason.reason}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        guestName: reservation.guest_name,
        reservationId,
      }),
      reason: noShowReason.reason,
    },
  })

  return { success: true }
}

export async function beginDisputeHold(
  reservationId: string,
  note: string,
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const parsedNote = parseRequiredStayNote(note, 'Add a short reason for the hold.')
  if (!parsedNote.ok) return { success: false, error: parsedNote.error }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, status, guest_name')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (!canStartDisputeHold(reservation.status)) {
    return { success: false, error: 'Dispute hold applies only to in-house stays or checkout in progress.' }
  }

  const result = await transitionReservation({
    reservationId,
    hotelId: profile.hotel_id,
    toStatus: 'dispute_hold',
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: { reason: parsedNote.note },
  })

  if (!result.success) return { success: false, error: result.error ?? 'Could not start dispute hold.' }

  revalidateStayViews()
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'dispute_hold_started',
    summary: `${reservation.guest_name}: billing dispute hold — ${parsedNote.note}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        guestName: reservation.guest_name,
        reservationId,
      }),
      reason: parsedNote.note,
      fromStatus: reservation.status,
    },
  })

  return { success: true }
}

export async function releaseDisputeHold(
  reservationId: string,
  note: string,
): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const parsedNote = parseRequiredStayNote(note, 'Add a short note explaining the resolution.')
  if (!parsedNote.ok) return { success: false, error: parsedNote.error }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, status, guest_name, check_out')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'dispute_hold') {
    return { success: false, error: 'This stay is not on dispute hold.' }
  }

  const { data: hotel } = await admin
    .from('hotels')
    .select('timezone')
    .eq('id', profile.hotel_id)
    .maybeSingle()
  const today = hotelTodayISO(normalizeHotelTimezone(hotel?.timezone))
  const toStatus = statusAfterDisputeHoldRelease(reservation.check_out, today)

  const result = await transitionReservation({
    reservationId,
    hotelId: profile.hotel_id,
    toStatus,
    actorId: userId,
    actorRole: normalizeActorRole(profile.role),
    payload: { note: parsedNote.note },
  })

  if (!result.success) {
    return { success: false, error: result.error ?? 'Could not release dispute hold.' }
  }

  revalidateStayViews()
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'dispute_hold_released',
    summary: `${reservation.guest_name}: dispute hold released (${toStatus.replace(/_/g, ' ')}) — ${parsedNote.note}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        guestName: reservation.guest_name,
        reservationId,
      }),
      reason: parsedNote.note,
      note: parsedNote.note,
      toStatus,
    },
  })

  return { success: true }
}

export async function releaseNoShowRoomHold(reservationId: string): Promise<StayActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { profile, userId } = await requireManager()
  if (!profile?.hotel_id || !userId || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, status, room_id, guest_name, room_held_until')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'no_show' || !reservation.room_held_until) {
    return { success: false, error: 'This reservation is not holding a room after no-show.' }
  }

  await admin
    .from('reservations')
    .update({ room_held_until: null })
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)

  if (reservation.room_id) {
    const { data: hotelRow } = await admin
      .from('hotels')
      .select('timezone')
      .eq('id', profile.hotel_id)
      .maybeSingle()
    const tz = normalizeHotelTimezone(hotelRow?.timezone)
    const today = hotelTodayISO(tz)
    const { roomHasClash } = await import('@/lib/data/occupancy')
    const stillBlocked = await roomHasClash(
      admin,
      profile.hotel_id,
      reservation.room_id,
      today,
      addDaysISO(today, 1),
      { excludeReservationId: reservationId },
    )
    if (!stillBlocked) {
      await admin
        .from('rooms')
        .update({ status: 'available', updated_by: userId })
        .eq('id', reservation.room_id)
        .eq('hotel_id', profile.hotel_id)
    }
  }

  revalidateStayViews()
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: userId,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservationId,
    action: 'no_show_room_released',
    summary: `${reservation.guest_name}: no-show room hold released`,
  })

  return { success: true }
}

export async function getRoomsWithRates(): Promise<
  StayActionResult<
    {
      id: string
      number: string
      nightlyRate: number
      weeklyRate: number
      monthlyRate: number
      annualRate: number
    }[]
  >
> {
  const { profile } = await requireManager()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('rooms')
    .select(
      'id, number, nightly_rate, weekly_rate, monthly_rate, annual_rate, room_categories(default_nightly_rate, default_weekly_rate, default_monthly_rate, default_annual_rate)',
    )
    .eq('hotel_id', profile.hotel_id)
    .order('number')

  if (error) return { success: false, error: error.message }

  const rooms = (data ?? []).map((r) => {
    const cat = r.room_categories as {
      default_nightly_rate?: number
      default_weekly_rate?: number | null
      default_monthly_rate?: number | null
      default_annual_rate?: number | null
    } | null
    const nightlyRate =
      r.nightly_rate != null ? Number(r.nightly_rate) : Number(cat?.default_nightly_rate ?? 0)
    const weeklyRate =
      r.weekly_rate != null ? Number(r.weekly_rate) : Number(cat?.default_weekly_rate ?? 0)
    const monthlyRate =
      r.monthly_rate != null
        ? Number(r.monthly_rate)
        : Number(cat?.default_monthly_rate ?? 0)
    const annualRate =
      r.annual_rate != null ? Number(r.annual_rate) : Number(cat?.default_annual_rate ?? 0)
    return { id: r.id, number: r.number, nightlyRate, weeklyRate, monthlyRate, annualRate }
  })

  return { success: true, data: rooms }
}
