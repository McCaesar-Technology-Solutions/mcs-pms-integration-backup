import { calculateStayTotal, roundMoney, type RateType } from '@/lib/pricing/stay-totals'
import { OCCUPYING_STATUSES } from '@/lib/reservations/lifecycle'
import { stayNights } from '@/lib/stays/helpers'

export const EARLY_CHECK_IN_OCCUPIED_ERROR =
  'The previous guest is still in this room. Check them out before early check-in.'

export interface EarlyCheckInQuote {
  effectiveCheckIn: string
  extraNights: number
  previousTotal: number
  newTotal: number
  addedAmount: number
}

/** Booked arrival is after hotel today. Same-day and late arrivals are not early. */
export function isEarlyCheckIn(bookedCheckIn: string, hotelToday: string): boolean {
  return bookedCheckIn > hotelToday
}

export function earlyCheckInQuote(input: {
  bookedCheckIn: string
  checkOut: string
  hotelToday: string
  rateType: RateType
  nightlyRate: number
  weeklyRate?: number
  monthlyRate?: number
  annualRate?: number
}): EarlyCheckInQuote | null {
  if (!isEarlyCheckIn(input.bookedCheckIn, input.hotelToday)) return null
  if (input.rateType === 'annual') return null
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
  return {
    effectiveCheckIn: input.hotelToday,
    extraNights: stayNights(input.hotelToday, input.checkOut) - stayNights(input.bookedCheckIn, input.checkOut),
    previousTotal,
    newTotal,
    addedAmount: roundMoney(newTotal - previousTotal),
  }
}

export function roomStillOccupied(statuses: Array<string | null | undefined>): boolean {
  return statuses.some((status) =>
    (OCCUPYING_STATUSES as readonly string[]).includes(status ?? ''),
  )
}

export function earlyCheckInOccupiedError(guestName: string | null | undefined): string {
  const name = guestName?.trim()
  if (!name) return EARLY_CHECK_IN_OCCUPIED_ERROR
  return `${name} is still in this room. Check them out before early check-in.`
}

/** Pull an already-issued stay invoice back to the new arrival. Null when it already covers that date. */
export function pulledForwardInvoiceStart(
  existingStart: string | null | undefined,
  effectiveCheckIn: string,
): string | null {
  if (!existingStart || existingStart <= effectiveCheckIn) return null
  return effectiveCheckIn
}
