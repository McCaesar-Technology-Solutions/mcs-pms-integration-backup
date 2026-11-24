import type { RoomRates } from '@/lib/pricing/room-rates'
import { isAnnualBillingPeriod, type RateType } from '@/lib/pricing/stay-totals'
import { stayNights } from '@/lib/stays/helpers'

/** Website Request-to-Book uses monthly rates only for stays of 30 nights or more. */
export const WEBSITE_MONTHLY_MIN_NIGHTS = 30
/** Website Request-to-Book uses weekly rates only for stays of 7 nights or more. */
export const WEBSITE_WEEKLY_MIN_NIGHTS = 7

/**
 * Default channel policy when the guest has not chosen a rate plan.
 *
 * Nightly / weekly / monthly may be inferred from stay length.
 * Annual is never inferred from dates alone — it must be requested explicitly
 * (same rule as staff walk-in/booking screens: annual is an opt-in rate plan).
 * Annual amounts are never prorated.
 */
export function selectWebsiteStayRateType(
  checkIn: string,
  checkOut: string,
  rates: RoomRates,
): RateType {
  const nights = stayNights(checkIn, checkOut)
  if (nights >= WEBSITE_MONTHLY_MIN_NIGHTS && rates.monthlyRate > 0) return 'monthly'
  if (nights >= WEBSITE_WEEKLY_MIN_NIGHTS && rates.weeklyRate > 0) return 'weekly'
  return 'nightly'
}

export type ResolveWebsiteStayRateTypeResult =
  | { ok: true; rateType: RateType }
  | { ok: false; code: 'MISSING_PRICE' | 'INVALID_ANNUAL_DATES' | 'INVALID_RATE_TYPE'; error: string }

/**
 * Resolve the rate plan for a website quote.
 * Pass `requested` when the guest (or staff discrepancy path) explicitly chooses a plan.
 * Requesting annual without a category annual rate fails closed — never substitutes monthly.
 */
export function resolveWebsiteStayRateType(
  checkIn: string,
  checkOut: string,
  rates: RoomRates,
  requested?: RateType | null,
): ResolveWebsiteStayRateTypeResult {
  if (requested == null) {
    return { ok: true, rateType: selectWebsiteStayRateType(checkIn, checkOut, rates) }
  }

  if (requested === 'annual') {
    if (!(rates.annualRate > 0)) {
      return {
        ok: false,
        code: 'MISSING_PRICE',
        error: 'Annual rate is missing for this category.',
      }
    }
    if (!isAnnualBillingPeriod(checkIn, checkOut)) {
      return {
        ok: false,
        code: 'INVALID_ANNUAL_DATES',
        error:
          'Annual pricing requires arrival through the same calendar date next year and is not prorated.',
      }
    }
    return { ok: true, rateType: 'annual' }
  }

  if (requested === 'weekly') {
    if (!(rates.weeklyRate > 0)) {
      return { ok: false, code: 'MISSING_PRICE', error: 'Weekly rate is missing.' }
    }
    return { ok: true, rateType: 'weekly' }
  }

  if (requested === 'monthly') {
    if (!(rates.monthlyRate > 0)) {
      return { ok: false, code: 'MISSING_PRICE', error: 'Monthly rate is missing.' }
    }
    return { ok: true, rateType: 'monthly' }
  }

  if (requested === 'nightly') {
    if (!(rates.nightlyRate > 0)) {
      return { ok: false, code: 'MISSING_PRICE', error: 'Category nightly rate is missing.' }
    }
    return { ok: true, rateType: 'nightly' }
  }

  return { ok: false, code: 'INVALID_RATE_TYPE', error: 'Unsupported rate plan.' }
}

/** True when the stay is eligible for an explicit annual rate-plan offer. */
export function websiteStayAllowsAnnualOffer(
  checkIn: string,
  checkOut: string,
  rates: RoomRates,
): boolean {
  return rates.annualRate > 0 && isAnnualBillingPeriod(checkIn, checkOut)
}
