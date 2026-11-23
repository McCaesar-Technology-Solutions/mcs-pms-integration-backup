import { calculateStayTotal, roundMoney, type RateType } from '@/lib/pricing/stay-totals'
import { stayNights } from '@/lib/stays/helpers'

export const LATE_CHECK_IN_OCCUPIED_ERROR =
  'The previous guest is still in this room. Check them out before check-in.'

export function lateCheckInOccupiedError(guestName: string | null | undefined): string {
  const name = guestName?.trim()
  if (!name) return LATE_CHECK_IN_OCCUPIED_ERROR
  return `${name} is still in this room. Check them out before check-in.`
}

export const LATE_CHECK_IN_ENDED_ERROR =
  'This booking has already ended. Make a new reservation.'

export function lateCheckInEndedError(checkOut: string | null | undefined): string {
  if (!checkOut) return LATE_CHECK_IN_ENDED_ERROR
  return `This booking ended on ${checkOut}. Make a new reservation.`
}

export const LATE_CHECK_IN_NO_SHOW_ENDED_ERROR =
  'This no-show cannot be checked in. The booked stay has ended.'

export interface LateCheckInQuote {
  effectiveCheckIn: string
  droppedNights: number
  previousTotal: number
  newTotal: number
  removedAmount: number
}

/** Booked arrival is before hotel today. Same-day arrivals are not late. */
export function isLateCheckIn(bookedCheckIn: string, hotelToday: string): boolean {
  return Boolean(bookedCheckIn && hotelToday && bookedCheckIn < hotelToday)
}

export function lateCheckInQuote(input: {
  bookedCheckIn: string
  checkOut: string
  hotelToday: string
  rateType: RateType
  nightlyRate: number
  weeklyRate?: number
  monthlyRate?: number
  annualRate?: number
}): LateCheckInQuote | null {
  if (!isLateCheckIn(input.bookedCheckIn, input.hotelToday)) return null
  if (input.rateType === 'annual') return null
  if (input.hotelToday >= input.checkOut) return null
  const weekly = input.weeklyRate ?? 0
  const monthly = input.monthlyRate ?? 0
  const annual = input.annualRate ?? 0
  const previousTotal = calculateStayTotal(
    input.rateType,
    input.bookedCheckIn,
    input.checkOut,
    input.nightlyRate,
    monthly,
    weekly,
    annual,
  )
  const newTotal = calculateStayTotal(
    input.rateType,
    input.hotelToday,
    input.checkOut,
    input.nightlyRate,
    monthly,
    weekly,
    annual,
  )
  const droppedNights =
    stayNights(input.bookedCheckIn, input.checkOut) - stayNights(input.hotelToday, input.checkOut)
  if (droppedNights <= 0) return null
  return {
    effectiveCheckIn: input.hotelToday,
    droppedNights,
    previousTotal,
    newTotal,
    removedAmount: roundMoney(previousTotal - newTotal),
  }
}

/** Push an already-issued stay invoice start to the new arrival. Null when it already starts on or after that date. */
export function pushedForwardInvoiceStart(
  existingStart: string | null | undefined,
  effectiveCheckIn: string,
): string | null {
  if (!existingStart || existingStart >= effectiveCheckIn) return null
  return effectiveCheckIn
}
