'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import { checkInStay } from '@/app/actions/stays'
import { findAvailableRooms, roomHasClash } from '@/lib/data/occupancy'
import { AnnualBillingPeriodError, calculateStayTotal, type RateType } from '@/lib/pricing/stay-totals'
import { getRoomRates } from '@/lib/pricing/room-rates'
import { createReservationSchema, updateReservationSchema } from '@/lib/validations'
import { phoneSchema } from '@/lib/phone'
import { guestIdDocumentFieldShape, parseGuestIdDocumentFields, refineGuestIdDocumentFields } from '@/lib/guests/id-document'
import { createAdminClient } from '@/lib/supabase/admin'
import { writeAuditLog, moneyDelta } from '@/lib/audit/log'
import { moneyAuditContext, putAmountChange } from '@/lib/audit/money'
import { requireAuditReason } from '@/lib/audit/reason'
import { formatGhs } from '@/lib/format/money'
import { validateReservationCancellation } from '@/lib/reservations/cancel-eligibility'
import {
  applyCancellationRules,
  loadHotelCancellationDefaults,
} from '@/lib/reservations/cancellation-rules'
import { canUpdateReservationFields } from '@/lib/reservations/lifecycle'
import { transitionReservation } from '@/lib/reservations/state-machine'
import { normalizeActorRole } from '@/lib/reservations/transitions'
import { runNotifyTask } from '@/lib/notifications/notify-task'
import {
  applyDepositDisposition,
  type DepositDisposition,
  requiresDepositDisposition,
  validateDepositDispositionInput,
} from '@/lib/billing/deposit-disposition'
import {
  refreshPreCheckoutPaymentStatus,
  reservationBalanceDue,
} from '@/lib/billing/reservation-payment'
import { applyStayPayment } from '@/lib/billing/apply-stay-payment'
import { computeDiscountAmount, normalizeDiscountType } from '@/lib/billing/discount'
import { canApplyGuestDiscount } from '@/lib/auth/tenant-access'
import { todayISO } from '@/lib/stays/helpers'
import { revalidateStayViews } from '@/lib/stays/revalidate'
import type { InvoiceExportRow } from '@/lib/export/types'
import type { PaymentMethod, ReservationChannel, ReservationStatus } from '@/types'

export type ReservationActionResult =
  | { success: true; invoiceId?: string; invoicePreview?: InvoiceExportRow }
  | { success: false; error: string }

export interface RoomSuggestion {
  id: string
  number: string
}

export type CreateReservationResult =
  | { success: true; id: string }
  | { success: false; error: string; suggestions?: RoomSuggestion[] }

export type BookAndCheckInResult =
  | {
      success: true
      data: {
        loginUrl: string
        token: string
        guestId: string
        reservationId: string
        portalPin: string
        invoiceId: string | null
        invoicePreview?: InvoiceExportRow
        invoiceError?: string
      }
    }
  | { success: false; error: string; suggestions?: RoomSuggestion[] }

const bookAndCheckInSchema = createReservationSchema.extend({
  phone: phoneSchema,
  email: z.string().email().optional().or(z.literal('')),
  ...guestIdDocumentFieldShape,
  /** Optional GRA tax on the stay invoice created at check-in (default off). */
  includeTax: z.boolean().optional(),
  billToSameAsGuest: z.boolean().optional(),
  billToName: z.string().max(120).optional().or(z.literal('')),
  /** Go-live / in-house enrollment — skip welcome + new-booking SMS noise. */
  quietEnrollment: z.boolean().optional(),
}).superRefine(refineGuestIdDocumentFields)

const VALID_CHANNELS: ReservationChannel[] = [
  'airbnb',
  'booking_com',
  'direct',
  'walk_in',
  'other',
  'emergency_gap',
]

async function requireManager() {
  const result = await requireVerifiedStaff()
  if (!result.ok) return { supabase: result.supabase, profile: null }
  return { supabase: result.supabase, profile: result.profile }
}

function revalidateReservationViews() {
  revalidatePath('/owner/reservations')
  revalidatePath('/manager/reservations')
  revalidatePath('/receptionist/reservations')
  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
  revalidatePath('/receptionist/dashboard')
  revalidatePath('/owner/billing')
  revalidatePath('/owner/gra-reports')
  revalidatePath('/owner/guests')
  revalidatePath('/manager/guests')
  revalidatePath('/receptionist/guests')
}

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'mtn_momo',
  'telecel_cash',
  'airteltigo',
  'visa',
  'mastercard',
  'cash',
  'bank_transfer',
]

export async function createReservation(
  input: unknown,
  opts?: { quiet?: boolean },
): Promise<CreateReservationResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = createReservationSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const { supabase, profile } = await requireManager()
  if (!profile || !['owner', 'manager', 'receptionist'].includes(profile.role) || !profile.hotel_id) {
    return { success: false, error: 'Not authorized.' }
  }

  const data = parsed.data
  if (data.checkOut <= data.checkIn) {
    return { success: false, error: 'Check-out must be after check-in.' }
  }

  const rateType = data.rateType as RateType

  if (await roomHasClash(supabase, profile.hotel_id, data.roomId, data.checkIn, data.checkOut)) {
    const suggestions = await findAvailableRooms(
      supabase,
      profile.hotel_id,
      data.checkIn,
      data.checkOut,
    )
    return {
      success: false,
      error: 'That room is already booked or occupied for these dates.',
      suggestions,
    }
  }

  const admin = createAdminClient()
  const roomRates = await getRoomRates(admin, data.roomId, profile.hotel_id)
  if (rateType === 'weekly' && roomRates.weeklyRate <= 0) {
    return { success: false, error: 'This category has no weekly rate.' }
  }
  if (rateType === 'monthly' && roomRates.monthlyRate <= 0) {
    return { success: false, error: 'This category has no monthly rate.' }
  }
  if (rateType === 'annual' && roomRates.annualRate <= 0) {
    return { success: false, error: 'This category has no annual rate.' }
  }
  const nightlyRate = roomRates.nightlyRate
  const weeklyRate = roomRates.weeklyRate
  const monthlyRate = roomRates.monthlyRate
  const annualRate = roomRates.annualRate

  let total: number
  try {
    total = calculateStayTotal(
      rateType,
      data.checkIn,
      data.checkOut,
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
  const requestedDiscount =
    (data.discountType != null && data.discountType !== 'none') ||
    (data.discountValue ?? 0) > 0 ||
    Boolean(data.discountReason?.trim())
  if (requestedDiscount && !canApplyGuestDiscount(profile.role)) {
    return { success: false, error: 'Only managers and owners can apply guest discounts.' }
  }
  const discountType = canApplyGuestDiscount(profile.role)
    ? (data.discountType ?? 'none')
    : 'none'
  const discountValue = canApplyGuestDiscount(profile.role) ? (data.discountValue ?? 0) : 0
  const discountAmount = computeDiscountAmount(total, discountType, discountValue)
  const rawDiscountReason = discountAmount > 0 ? (data.discountReason?.trim() || null) : null
  if (discountAmount > 0) {
    const discountCheck = requireAuditReason(rawDiscountReason, 'Add a short reason for the discount.')
    if (!discountCheck.ok) return { success: false, error: discountCheck.error }
  }
  const discountReason = rawDiscountReason

  const { data: row, error } = await admin
    .from('reservations')
    .insert({
      hotel_id: profile.hotel_id,
      room_id: data.roomId,
      guest_id: data.guestId ?? null,
      guest_name: data.guestName.trim(),
      check_in: data.checkIn,
      check_out: data.checkOut,
      status: 'inquiry',
      channel: data.channel,
      rate_type: rateType,
      nightly_rate: nightlyRate,
      weekly_rate: weeklyRate,
      monthly_rate: monthlyRate,
      annual_rate: annualRate,
      total_amount: total,
      discount_type: discountType,
      discount_value: discountValue,
      discount_amount: discountAmount,
      discount_reason: discountReason,
      payment_status: 'unpaid',
      amount_paid: 0,
      deposit_amount: 0,
      created_by: profile.id,
    })
    .select('id')
    .single()

  if (error || !row) {
    return { success: false, error: error?.message ?? 'Could not create reservation.' }
  }

  const { data: room } = await admin.from('rooms').select('number').eq('id', data.roomId).maybeSingle()

  void import('@/lib/payroll/commissions').then(({ accrueReservationCommissions }) =>
    accrueReservationCommissions(admin, {
      hotelId: profile.hotel_id!,
      reservationId: row.id,
      earnerProfileId: profile.id,
      earnerRole: profile.role as 'owner' | 'manager' | 'receptionist' | 'technician',
      stayTotal: Math.max(0, total - discountAmount),
      roomLabel: room?.number ?? null,
    }).catch((err) => console.error('[payroll] reservation commission failed', err)),
  )

  let guestPhone: string | undefined
  if (data.guestId) {
    const { data: guest } = await admin
      .from('guests')
      .select('phone')
      .eq('id', data.guestId)
      .maybeSingle()
    guestPhone = guest?.phone?.trim() || undefined
  }

  const confirmed = await transitionReservation({
    reservationId: row.id,
    hotelId: profile.hotel_id,
    toStatus: 'confirmed',
    actorId: profile.id,
    actorRole: normalizeActorRole(profile.role),
    payload: {
      guestPhone,
      roomNumber: room?.number ?? null,
      channel: data.channel,
    },
  })
  if (!confirmed.success) {
    await admin.from('reservations').delete().eq('id', row.id)
    if (confirmed.code === 'ROOM_CONFLICT') {
      const suggestions = await findAvailableRooms(
        supabase,
        profile.hotel_id,
        data.checkIn,
        data.checkOut,
      )
      return {
        success: false,
        error: 'That room was just booked for these dates. Pick another room.',
        suggestions,
      }
    }
    return { success: false, error: confirmed.error ?? 'Could not confirm reservation.' }
  }

  void (async () => {
    const admin = createAdminClient()
    const { data: room } = await admin.from('rooms').select('number').eq('id', data.roomId).maybeSingle()
    const details = moneyAuditContext({
      actorRole: profile.role,
      guestName: data.guestName.trim(),
      roomNumber: room?.number,
      reservationId: row.id,
    })
    if (discountAmount > 0) {
      putAmountChange(details, 'discount', 0, discountAmount)
      if (discountReason) details.reason = discountReason
    }
    const discountNote =
      discountAmount > 0
        ? ` (discount ${formatGhs(discountAmount)}${discountReason ? ` — ${discountReason}` : ''})`
        : ''
    await writeAuditLog({
      hotelId: profile.hotel_id!,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'reservation',
      entityId: row.id,
      action: 'created',
      summary: opts?.quiet
        ? `In-house enrollment for ${data.guestName.trim()}${room?.number ? ` — Room ${room.number}` : ''} (${data.checkIn} → ${data.checkOut})${discountNote}`
        : `Booking for ${data.guestName.trim()}${room?.number ? ` — Room ${room.number}` : ''} (${data.checkIn} → ${data.checkOut}, ${data.channel})${discountNote}`,
      details,
    })
  })()

  if (!opts?.quiet) {
    void import('@/lib/notifications/stays').then(async ({ notifyManagersNewReservation }) => {
      const admin = createAdminClient()
      const { data: room } = await admin.from('rooms').select('number').eq('id', data.roomId).maybeSingle()
      runNotifyTask(
        notifyManagersNewReservation({
          hotelId: profile.hotel_id!,
          reservationId: row.id,
          guestName: data.guestName,
          roomNumber: room?.number ?? null,
          checkIn: data.checkIn,
          checkOut: data.checkOut,
          channel: data.channel,
        }),
        {
          templateKey: 'reservation_new_manager',
          hotelId: profile.hotel_id!,
        },
      )
    })
  }

  revalidateReservationViews()
  return { success: true, id: row.id }
}

export async function bookAndCheckIn(input: unknown): Promise<BookAndCheckInResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = bookAndCheckInSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const idParsed = parseGuestIdDocumentFields(parsed.data)
  if (!idParsed.ok) return { success: false, error: idParsed.error }

  const { quietEnrollment, phone, email, idDocumentType, idDocumentNumber, idDocumentCountry, includeTax, billToSameAsGuest, billToName, ...reservationFields } =
    parsed.data

  const createResult = await createReservation(reservationFields, {
    quiet: quietEnrollment === true,
  })
  if (!createResult.success) {
    return createResult
  }

  const checkInResult = await checkInStay(
    createResult.id,
    {
      phone: phone.trim(),
      email: email || undefined,
      guestId: reservationFields.guestId ?? undefined,
      guestName: reservationFields.guestName,
      idDocumentType,
      idDocumentNumber,
      idDocumentCountry,
      includeTax: includeTax === true,
      billToSameAsGuest,
      billToName,
    },
    { quiet: quietEnrollment === true },
  )

  if (!checkInResult.success || !checkInResult.data) {
    const admin = createAdminClient()
    await admin.from('reservations').delete().eq('id', createResult.id)
    return {
      success: false,
      error: checkInResult.success ? 'Check-in failed.' : checkInResult.error,
    }
  }

  revalidateReservationViews()
  return {
    success: true,
    data: {
      ...checkInResult.data,
      reservationId: createResult.id,
    },
  }
}

export async function updateReservation(id: string, input: unknown): Promise<CreateReservationResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = updateReservationSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const { supabase, profile } = await requireManager()
  if (!profile || !['owner', 'manager', 'receptionist'].includes(profile.role) || !profile.hotel_id) {
    return { success: false, error: 'Not authorized.' }
  }

  const { data: existing } = await supabase
    .from('reservations')
    .select('*')
    .eq('id', id)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!existing) return { success: false, error: 'Reservation not found.' }
  if (!canUpdateReservationFields(existing.status)) {
    return { success: false, error: 'This reservation cannot be edited in its current state.' }
  }

  const checkIn = parsed.data.checkIn ?? existing.check_in
  const checkOut = parsed.data.checkOut ?? existing.check_out
  const roomId = parsed.data.roomId ?? existing.room_id ?? undefined

  if (!roomId) return { success: false, error: 'Select a room.' }
  if (checkOut <= checkIn) {
    return { success: false, error: 'Check-out must be after check-in.' }
  }

  const rateType = (parsed.data.rateType ?? existing.rate_type ?? 'nightly') as RateType
  const admin = createAdminClient()
  const roomRates = await getRoomRates(admin, roomId, profile.hotel_id)
  const repriceFromCategory =
    (parsed.data.rateType != null && parsed.data.rateType !== existing.rate_type) ||
    (parsed.data.roomId != null && parsed.data.roomId !== existing.room_id)

  const nightlyRate = repriceFromCategory
    ? roomRates.nightlyRate
    : existing.nightly_rate != null
      ? Number(existing.nightly_rate)
      : roomRates.nightlyRate
  const weeklyRate = repriceFromCategory
    ? roomRates.weeklyRate
    : existing.weekly_rate != null
      ? Number(existing.weekly_rate)
      : roomRates.weeklyRate
  const monthlyRate = repriceFromCategory
    ? roomRates.monthlyRate
    : existing.monthly_rate != null
      ? Number(existing.monthly_rate)
      : roomRates.monthlyRate
  const annualRate = repriceFromCategory
    ? roomRates.annualRate
    : existing.annual_rate != null
      ? Number(existing.annual_rate)
      : roomRates.annualRate

  if (rateType === 'weekly' && weeklyRate <= 0) {
    return { success: false, error: 'Enter a weekly rate.' }
  }
  if (rateType === 'monthly' && monthlyRate <= 0) {
    return { success: false, error: 'Enter a monthly rate.' }
  }
  if (rateType === 'annual' && annualRate <= 0) {
    return { success: false, error: 'Enter an annual rate.' }
  }

  if (
    await roomHasClash(supabase, profile.hotel_id, roomId, checkIn, checkOut, {
      excludeReservationId: id,
      excludeGuestId: existing.guest_id ?? undefined,
    })
  ) {
    const suggestions = await findAvailableRooms(supabase, profile.hotel_id, checkIn, checkOut, {
      excludeReservationId: id,
    })
    return {
      success: false,
      error: 'That room is already booked or occupied for these dates.',
      suggestions,
    }
  }

  let total: number
  try {
    total = calculateStayTotal(
      rateType,
      checkIn,
      checkOut,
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
  const discountFieldsProvided =
    parsed.data.discountType !== undefined ||
    parsed.data.discountValue !== undefined ||
    parsed.data.discountReason !== undefined
  if (discountFieldsProvided && !canApplyGuestDiscount(profile.role)) {
    return { success: false, error: 'Only managers and owners can apply guest discounts.' }
  }

  const discountType = canApplyGuestDiscount(profile.role)
    ? normalizeDiscountType(parsed.data.discountType ?? existing.discount_type ?? 'none')
    : normalizeDiscountType(existing.discount_type ?? 'none')
  const discountValue = canApplyGuestDiscount(profile.role)
    ? (parsed.data.discountValue ?? Number(existing.discount_value ?? 0))
    : Number(existing.discount_value ?? 0)
  const discountAmount = computeDiscountAmount(total, discountType, discountValue)
  const discountReason =
    discountAmount > 0
      ? canApplyGuestDiscount(profile.role) && parsed.data.discountReason !== undefined
        ? parsed.data.discountReason.trim() || null
        : existing.discount_reason
      : null
  if (discountAmount > 0) {
    const discountCheck = requireAuditReason(discountReason, 'Add a short reason for the discount.')
    if (!discountCheck.ok) return { success: false, error: discountCheck.error }
  }

  const { error } = await admin
    .from('reservations')
    .update({
      room_id: roomId,
      guest_name: parsed.data.guestName?.trim() ?? existing.guest_name,
      check_in: checkIn,
      check_out: checkOut,
      channel: (parsed.data.channel ?? existing.channel) as ReservationChannel,
      rate_type: rateType,
      nightly_rate: nightlyRate,
      weekly_rate: weeklyRate,
      monthly_rate: monthlyRate,
      annual_rate: annualRate,
      total_amount: total,
      discount_type: discountType,
      discount_value: discountValue,
      discount_amount: discountAmount,
      discount_reason: discountReason,
    })
    .eq('id', id)
    .eq('hotel_id', profile.hotel_id)
  if (error) return { success: false, error: error.message }

  await refreshPreCheckoutPaymentStatus(admin, id)

  const guestName = parsed.data.guestName?.trim() ?? existing.guest_name
  const roomIds = [...new Set([existing.room_id, roomId].filter((id): id is string => Boolean(id)))]
  const { data: roomRows } = await admin.from('rooms').select('id, number').in('id', roomIds)
  const roomNumberFor = (id: string | null | undefined) =>
    roomRows?.find((room) => room.id === id)?.number ?? null
  const nextRoomNumber = roomNumberFor(roomId)
  const changes: string[] = []
  if (existing.guest_name !== guestName) changes.push(`Guest: ${existing.guest_name} → ${guestName}`)
  if (existing.check_in !== checkIn || existing.check_out !== checkOut) {
    changes.push(`Dates: ${existing.check_in}–${existing.check_out} → ${checkIn}–${checkOut}`)
  }
  if (existing.room_id !== roomId) {
    const previousRoomNumber = roomNumberFor(existing.room_id)
    changes.push(
      previousRoomNumber && nextRoomNumber
        ? `Room: ${previousRoomNumber} → ${nextRoomNumber}`
        : 'Room changed',
    )
  }
  const nightlyDelta = moneyDelta('Nightly rate', existing.nightly_rate, nightlyRate)
  if (nightlyDelta) changes.push(nightlyDelta)
  const weeklyDelta = moneyDelta('Weekly rate', existing.weekly_rate, weeklyRate)
  if (weeklyDelta) changes.push(weeklyDelta)
  const monthlyDelta = moneyDelta('Monthly rate', existing.monthly_rate, monthlyRate)
  if (monthlyDelta) changes.push(monthlyDelta)
  const annualDelta = moneyDelta('Annual rate', existing.annual_rate, annualRate)
  if (annualDelta) changes.push(annualDelta)
  if ((existing.rate_type ?? 'nightly') !== rateType) {
    changes.push(`Rate type: ${existing.rate_type ?? 'nightly'} → ${rateType}`)
  }
  const totalDelta = moneyDelta('Total', existing.total_amount, total)
  if (totalDelta) changes.push(totalDelta)
  if (
    (existing.discount_type ?? 'none') !== discountType ||
    Number(existing.discount_value ?? 0) !== discountValue ||
    Number(existing.discount_amount ?? 0) !== discountAmount ||
    (existing.discount_reason ?? null) !== (discountReason ?? null)
  ) {
    changes.push(
      `Discount: ${discountType === 'none' ? 'none' : `${discountType} ${discountValue} (${formatGhs(discountAmount)})`}${
        discountReason ? ` — ${discountReason}` : ''
      }`,
    )
  }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: id,
    action: 'updated',
    summary:
      changes.length > 0
        ? `Reservation for ${guestName}: ${changes.join('; ')}`
        : `Reservation updated for ${guestName}`,
    details: {
      ...moneyAuditContext({
        actorRole: profile.role,
        guestName,
        roomNumber: nextRoomNumber,
        reservationId: id,
      }),
      ...(discountReason ? { reason: discountReason } : {}),
      before: {
        guestName: existing.guest_name,
        checkIn: existing.check_in,
        checkOut: existing.check_out,
        roomId: existing.room_id,
        nightlyRate: existing.nightly_rate,
        weeklyRate: existing.weekly_rate,
        monthlyRate: existing.monthly_rate,
        rateType: existing.rate_type,
        total: existing.total_amount,
        discountAmount: Number(existing.discount_amount ?? 0),
      },
      after: {
        guestName,
        checkIn,
        checkOut,
        roomId,
        nightlyRate,
        weeklyRate,
        monthlyRate,
        rateType,
        total,
        discountAmount,
      },
    },
  })

  revalidateReservationViews()
  return { success: true, id }
}

async function setReservationStatus(
  id: string,
  hotelId: string,
  status: ReservationStatus,
  actorId: string,
  actorRole: string,
  payload?: Record<string, unknown>,
  eventType?: string,
): Promise<ReservationActionResult> {
  const result = await transitionReservation({
    reservationId: id,
    hotelId,
    toStatus: status,
    actorId,
    actorRole: normalizeActorRole(actorRole),
    payload,
    eventType,
  })
  if (!result.success) return { success: false, error: result.error ?? 'Status update failed.' }
  revalidateReservationViews()
  return { success: true }
}

export async function beginCheckoutReservation(id: string): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { beginCheckoutStay } = await import('@/app/actions/stays')
  const result = await beginCheckoutStay(id)
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return { success: true }
}

export async function completeCheckoutReservation(
  id: string,
  paymentMethod: PaymentMethod = 'cash',
  earlyCheckout = false,
  includeTax = false,
  billTo?: {
    billToSameAsGuest?: boolean
    billToName?: string
    paymentAmount?: number
    payFullBalance?: boolean
  },
): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }
  const { completeCheckoutStay } = await import('@/app/actions/stays')
  const result = await completeCheckoutStay({
    reservationId: id,
    paymentMethod,
    earlyCheckout,
    includeTax,
    billToSameAsGuest: billTo?.billToSameAsGuest,
    billToName: billTo?.billToName,
    paymentAmount: billTo?.paymentAmount,
    payFullBalance: billTo?.payFullBalance,
  })
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return {
    success: true,
    invoiceId: result.data?.invoiceId ?? undefined,
    invoicePreview: result.data?.invoicePreview,
  }
}

export async function checkOutReservation(
  id: string,
  paymentMethod: PaymentMethod = 'cash',
  earlyCheckout = false,
  markAsPaid = true,
  includeTax = false,
): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }
  const { checkOutStay } = await import('@/app/actions/stays')
  const result = await checkOutStay({
    reservationId: id,
    paymentMethod,
    earlyCheckout,
    markAsPaid,
    includeTax,
  })
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return {
    success: true,
    invoiceId: result.data?.invoiceId ?? undefined,
    invoicePreview: result.data?.invoicePreview,
  }
}

export async function recordWalkoutReservation(
  id: string,
  paymentMethod: PaymentMethod = 'cash',
  earlyCheckout = false,
  includeTax = false,
  billTo?: { billToSameAsGuest?: boolean; billToName?: string },
): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
    return { success: false, error: 'Invalid payment method.' }
  }
  const { recordWalkoutStay } = await import('@/app/actions/stays')
  const result = await recordWalkoutStay(id, {
    paymentMethod,
    earlyCheckout,
    includeTax,
    billToSameAsGuest: billTo?.billToSameAsGuest,
    billToName: billTo?.billToName,
  })
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return { success: true, invoiceId: result.data?.invoiceId ?? undefined }
}

export async function emergencyCheckoutReservation(input: {
  reservationId: string
  gapName: string
  gapPhone: string
  gapEmail?: string
  gapCheckOut?: string
  reason: string
  gapNightlyRate?: number
  paymentMethod?: PaymentMethod
  includeTax?: boolean
  idDocumentType?: 'ghana_card' | 'passport' | 'drivers_license' | null
  idDocumentNumber?: string
  idDocumentCountry?: string
}): Promise<
  ReservationActionResult & {
    gapReservationId?: string
    gapInvoiceId?: string | null
    releasedInvoiceId?: string | null
  }
> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { emergencyCheckoutWithGapStay } = await import('@/app/actions/stays')
  const result = await emergencyCheckoutWithGapStay(input)
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return {
    success: true,
    invoiceId: result.data?.gapInvoiceId ?? undefined,
    gapReservationId: result.data?.gapReservationId,
    gapInvoiceId: result.data?.gapInvoiceId ?? null,
    releasedInvoiceId: result.data?.releasedInvoiceId ?? null,
  }
}

export async function approveLateCheckoutReservation(
  id: string,
  approvedUntil?: string,
  note?: string,
): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { approveLateCheckout } = await import('@/app/actions/stays')
  const result = await approveLateCheckout(id, { approvedUntil, note })
  if (!result.success) return { success: false, error: result.error }
  revalidateReservationViews()
  return { success: true }
}

export async function cancelReservation(
  id: string,
  options?: {
    depositDisposition?: DepositDisposition
    forceMajeure?: boolean
    forceMajeureDocUrl?: string
    hotelInitiated?: boolean
  },
): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const { supabase, profile } = await requireManager()
  if (!profile || !['owner', 'manager', 'receptionist'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const { data: reservation } = await supabase
    .from('reservations')
    .select(
      'hotel_id, guest_name, check_in, check_out, status, guest_id, room_id, amount_paid, rate_type, nightly_rate, weekly_rate, monthly_rate, annual_rate, total_amount, guests(phone)',
    )
    .eq('id', id)
    .eq('hotel_id', profile.hotel_id!)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const admin = createAdminClient()
  const eligibility = await validateReservationCancellation(admin, {
    id,
    status: reservation.status,
    guest_id: reservation.guest_id,
    hotel_id: reservation.hotel_id,
  })
  if (!eligibility.ok) return { success: false, error: eligibility.error }

  const hotelSettings = await loadHotelCancellationDefaults(admin, reservation.hotel_id)
  const cancellation = await applyCancellationRules(admin, {
    reservation: {
      id,
      hotel_id: reservation.hotel_id,
      check_in: reservation.check_in,
      amount_paid: reservation.amount_paid,
      total_amount: reservation.total_amount,
      rate_type: reservation.rate_type,
      nightly_rate: reservation.nightly_rate,
      weekly_rate: reservation.weekly_rate,
      monthly_rate: reservation.monthly_rate,
    },
    hotelSettings,
    cancelledAt: new Date(),
    forceMajeure: options?.forceMajeure,
    forceMajeureDocUrl: options?.forceMajeureDocUrl,
    hotelInitiated: options?.hotelInitiated,
    actorId: profile.id,
    actorRole: profile.role,
  })

  if (!cancellation.canCancel) {
    return { success: false, error: cancellation.reason ?? 'Cancellation not allowed.' }
  }

  if (
    cancellation.requiresManagerApproval &&
    !['owner', 'manager'].includes(profile.role)
  ) {
    return { success: false, error: 'Manager approval required for this cancellation.' }
  }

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
      reservationId: id,
      guestId: reservation.guest_id,
      guestName: reservation.guest_name,
      amountPaid,
      disposition: options.depositDisposition,
      reason: 'cancelled',
      actorId: profile.id,
      actorName: profile.name ?? 'Staff',
      actorRole: profile.role,
    })
    if (!applied.ok) return { success: false, error: applied.error }
  }

  const guestRow = reservation.guests as { phone?: string | null } | null
  const guestPhone = guestRow?.phone?.trim()

  const result = await setReservationStatus(
    id,
    reservation.hotel_id,
    'cancelled',
    profile.id,
    profile.role,
    {
      refundAmount: cancellation.refundAmount,
      penaltyAmount: cancellation.penaltyAmount,
      policyApplied: cancellation.policyApplied,
      guestPhone,
    },
    reservation.status === 'provisional' ? 'hold_cancelled' : undefined,
  )
  if (!result.success) return result

  const today = todayISO()
  const now = new Date().toISOString()

  if (reservation.guest_id) {
    const endedCheckOut =
      reservation.check_in > today ? reservation.check_in : today

    await admin
      .from('guests')
      .update({
        room_id: null,
        check_out: endedCheckOut,
        token: null,
        token_expires_at: now,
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
    entityId: id,
    action: 'cancelled',
    summary: `Cancelled booking for ${reservation.guest_name} (${reservation.check_in} → ${reservation.check_out})`,
  })

  const guest = reservation.guests as { phone?: string | null } | null
  const phone = guest?.phone?.trim()
  if (phone || reservation.guest_id) {
    void import('@/lib/notifications/stays').then(({ notifyGuestReservationCancelled }) =>
      runNotifyTask(
        notifyGuestReservationCancelled({
          hotelId: reservation.hotel_id,
          reservationId: id,
          guestId: reservation.guest_id,
          phone: phone ?? null,
          guestName: reservation.guest_name,
          checkIn: reservation.check_in,
          checkOut: reservation.check_out,
        }),
        {
          templateKey: 'reservation_cancelled',
          hotelId: reservation.hotel_id,
          channel: 'sms',
        },
      ),
    )
  }

  return { success: true }
}

const stayPaymentSchema = z.object({
  reservationId: z.string().uuid(),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  paymentMethod: z.enum([
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'cash',
    'bank_transfer',
  ]),
  reference: z.string().max(120).optional(),
})

/** @deprecated Use recordReservationPayment — kept for existing imports. */
export async function recordReservationDeposit(input: unknown): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  return recordReservationPayment(input)
}

export async function recordReservationPayment(input: unknown): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = stayPaymentSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment.' }
  }

  const { profile } = await requireManager()
  if (!profile || !['owner', 'manager', 'receptionist'].includes(profile.role) || !profile.hotel_id) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, guest_id, guest_name, room_id, status, total_amount, amount_paid')
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (
    reservation.status !== 'confirmed' &&
    reservation.status !== 'checked_in' &&
    reservation.status !== 'provisional'
  ) {
    return { success: false, error: 'Payments can only be recorded before check-out.' }
  }

  const total = Number(reservation.total_amount ?? 0)
  const currentPaid = Number(reservation.amount_paid ?? 0)
  const balance = reservationBalanceDue(total, currentPaid)
  if (parsed.data.amount > balance + 0.009) {
    return { success: false, error: `Payment exceeds balance due (₵${balance}).` }
  }

  const now = new Date().toISOString()
  const idempotencyKey = parsed.data.reference
    ? `deposit:${parsed.data.reservationId}:${parsed.data.reference}`
    : `deposit:${parsed.data.reservationId}:${now}`

  const payment = await applyStayPayment(admin, {
    hotelId: profile.hotel_id,
    reservationId: parsed.data.reservationId,
    amount: parsed.data.amount,
    paymentMethod: parsed.data.paymentMethod,
    provider: 'manual',
    providerReference: parsed.data.reference,
    idempotencyKey,
    metadata: { type: 'deposit' },
    phase: 'pre_arrival',
  })

  if (!payment.ok) return { success: false, error: payment.error }

  if (reservation.status === 'provisional') {
    const { transitionReservation } = await import('@/lib/reservations/state-machine')
    const { normalizeActorRole } = await import('@/lib/reservations/transitions')
    const confirmed = await transitionReservation({
      reservationId: reservation.id,
      hotelId: profile.hotel_id,
      toStatus: 'confirmed',
      actorId: profile.id,
      actorRole: normalizeActorRole(profile.role),
      payload: { depositAmount: parsed.data.amount },
    })
    if (!confirmed.success) {
      return { success: false, error: confirmed.error ?? 'Could not confirm reservation after payment.' }
    }
  }

  const paidBefore = Number(reservation.amount_paid ?? 0)
  let roomNumber: string | null = null
  if (reservation.room_id) {
    const { data: room } = await admin
      .from('rooms')
      .select('number')
      .eq('id', reservation.room_id)
      .maybeSingle()
    roomNumber = room?.number ?? null
  }
  const paymentDetails = moneyAuditContext({
    actorRole: profile.role,
    amount: parsed.data.amount,
    paymentMethod: parsed.data.paymentMethod,
    guestName: reservation.guest_name,
    roomNumber,
    reservationId: reservation.id,
  })
  putAmountChange(paymentDetails, 'amount', paidBefore, paidBefore + parsed.data.amount)
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'reservation',
    entityId: reservation.id,
    action: 'payment',
    summary: `Payment ${formatGhs(parsed.data.amount)} (${parsed.data.paymentMethod}) on ${reservation.guest_name} booking`,
    details: paymentDetails,
  })

  // Legacy: in-house without a stay invoice yet — seed invoice from reservation payments.
  if (reservation.status === 'checked_in' && !payment.invoiceId) {
    const { data: stayRow } = await admin
      .from('reservations')
      .select(
        'id, hotel_id, guest_id, guest_name, room_id, check_in, check_out, rate_type, nightly_rate, weekly_rate, monthly_rate, annual_rate, total_amount, amount_paid, payment_method, discount_type, discount_value, discount_amount, discount_reason',
      )
      .eq('id', reservation.id)
      .maybeSingle()

    if (stayRow) {
      try {
        const { createOrRefreshStayInvoice } = await import('@/lib/billing/build-stay-invoice')
        await createOrRefreshStayInvoice(admin, {
          reservation: stayRow,
          paymentMethod: parsed.data.paymentMethod,
          markAsPaid: false,
          // omit includeTax — preserve tax if the stay invoice already has GRA lines
        })
      } catch {
        // Deposit already recorded; invoice refresh can retry via Issue invoice.
      }
    }
  }

  revalidateReservationViews()
  return { success: true }
}

const channelPrepaidSchema = z.object({
  reservationId: z.string().uuid(),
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
    .default('bank_transfer'),
})

export async function markChannelPrepaid(input: unknown): Promise<ReservationActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = channelPrepaidSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const { profile } = await requireManager()
  if (!profile || !['owner', 'manager', 'receptionist'].includes(profile.role) || !profile.hotel_id) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, hotel_id, guest_id, guest_name, status, channel, total_amount, amount_paid')
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }
  if (reservation.status !== 'confirmed' && reservation.status !== 'checked_in') {
    return { success: false, error: 'Channel prepayment applies before check-out.' }
  }
  if (reservation.channel !== 'airbnb' && reservation.channel !== 'booking_com') {
    return { success: false, error: 'Use Record payment for direct and walk-in bookings.' }
  }

  const total = Number(reservation.total_amount ?? 0)
  const balance = reservationBalanceDue(total, Number(reservation.amount_paid ?? 0))
  if (balance <= 0) return { success: true }

  return recordReservationPayment({
    reservationId: parsed.data.reservationId,
    amount: balance,
    paymentMethod: parsed.data.paymentMethod,
    reference: `channel:${reservation.channel}`,
  })
}
