import type { RoomRates } from '@/lib/pricing/room-rates'
import { isAnnualBillingPeriod, type RateType } from '@/lib/pricing/stay-totals'
import { stayNights } from '@/lib/stays/helpers'

/** Website Request-to-Book uses monthly rates only for stays of 30 nights or more. */
export const WEBSITE_MONTHLY_MIN_NIGHTS = 30
/** Website Request-to-Book uses weekly rates only for stays of 7 nights or more. */
export const WEBSITE_WEEKLY_MIN_NIGHTS = 7

/**
 * Channel policy for unassigned-category website quotes.
 * Staff walk-in/booking screens still pick rate type explicitly.
 * Annual is selected only for an exact one-calendar-year billing period
 * when the category has an annual rate. Annual amounts are never prorated.
 * A short stay must not silently take a cheaper monthly/weekly proration.
 */
export function selectWebsiteStayRateType(
  checkIn: string,
  checkOut: string,
  rates: RoomRates,
): RateType {
  if (rates.annualRate > 0 && isAnnualBillingPeriod(checkIn, checkOut)) {
    return 'annual'
  }
  const nights = stayNights(checkIn, checkOut)
  if (nights >= WEBSITE_MONTHLY_MIN_NIGHTS && rates.monthlyRate > 0) return 'monthly'
  if (nights >= WEBSITE_WEEKLY_MIN_NIGHTS && rates.weeklyRate > 0) return 'weekly'
  return 'nightly'
}
