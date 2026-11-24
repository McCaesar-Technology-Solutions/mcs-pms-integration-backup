import type { RoomRates } from '@/lib/pricing/room-rates'
import type { RateType } from '@/lib/pricing/stay-totals'

/** Website Request-to-Book uses monthly rates only for stays of 30 nights or more. */
export const WEBSITE_MONTHLY_MIN_NIGHTS = 30
/** Website Request-to-Book uses weekly rates only for stays of 7 nights or more. */
export const WEBSITE_WEEKLY_MIN_NIGHTS = 7

/**
 * Channel policy for unassigned-category website quotes.
 * Staff walk-in/booking screens still pick rate type explicitly.
 * A short stay must not silently take a cheaper monthly/weekly proration.
 */
export function selectWebsiteStayRateType(nights: number, rates: RoomRates): RateType {
  if (nights >= WEBSITE_MONTHLY_MIN_NIGHTS && rates.monthlyRate > 0) return 'monthly'
  if (nights >= WEBSITE_WEEKLY_MIN_NIGHTS && rates.weeklyRate > 0) return 'weekly'
  return 'nightly'
}
