import { calculateStayTotal, type RateType } from '@/lib/pricing/stay-totals'
import type { RoomRates } from '@/lib/pricing/room-rates'
import { resolveWebsiteStayRateType } from '@/lib/pricing/website-stay-rate-basis'

export const PMS_LIST_CURRENCY = 'GHS' as const

export type ListingPricingPayload = {
  currency: typeof PMS_LIST_CURRENCY
  nightlyRate: number
  weeklyRate: number | null
  monthlyRate: number | null
  annualRate: number | null
  pricingVerified: true
  sourceUpdatedAt: string
}

export type ListingPricingBuildResult =
  | { ok: true; pricing: ListingPricingPayload }
  | { ok: false; code: string; error: string }

function asOptionalRate(value: number): number | null {
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 100) / 100
}

export function buildListingPricingPayload(
  rates: RoomRates,
  sourceUpdatedAt = new Date().toISOString(),
): ListingPricingBuildResult {
  if (!Number.isFinite(rates.nightlyRate)) {
    return { ok: false, code: 'INVALID_PRICE', error: 'Nightly rate is invalid.' }
  }
  if (
    rates.nightlyRate < 0 ||
    rates.weeklyRate < 0 ||
    rates.monthlyRate < 0 ||
    rates.annualRate < 0
  ) {
    return { ok: false, code: 'INVALID_PRICE', error: 'Rates cannot be negative.' }
  }
  if (rates.nightlyRate === 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Category nightly rate is missing.' }
  }
  return {
    ok: true,
    pricing: {
      currency: PMS_LIST_CURRENCY,
      nightlyRate: Math.round(rates.nightlyRate * 100) / 100,
      weeklyRate: asOptionalRate(rates.weeklyRate),
      monthlyRate: asOptionalRate(rates.monthlyRate),
      annualRate: asOptionalRate(rates.annualRate),
      pricingVerified: true,
      sourceUpdatedAt,
    },
  }
}

/** PMS-calculated stay subtotal for selected dates. Does not invent cleaning or service fees. */
export function calculateCategoryStayQuote(input: {
  checkIn: string
  checkOut: string
  nightlyRate: number
  weeklyRate?: number | null
  monthlyRate?: number | null
  annualRate?: number | null
  rateType?: RateType
}): { ok: true; amount: number; currency: 'GHS' } | { ok: false; code: string; error: string } {
  if (
    input.nightlyRate < 0 ||
    (input.weeklyRate ?? 0) < 0 ||
    (input.monthlyRate ?? 0) < 0 ||
    (input.annualRate ?? 0) < 0
  ) {
    return { ok: false, code: 'INVALID_PRICE', error: 'Rates cannot be negative.' }
  }
  if (input.nightlyRate <= 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Category nightly rate is missing.' }
  }
  if (input.checkOut <= input.checkIn) {
    return { ok: false, code: 'INVALID_DATES', error: 'Check-out must be after check-in.' }
  }
  const rates = {
    nightlyRate: input.nightlyRate,
    weeklyRate: input.weeklyRate ?? 0,
    monthlyRate: input.monthlyRate ?? 0,
    annualRate: input.annualRate ?? 0,
  }
  const resolved = resolveWebsiteStayRateType(
    input.checkIn,
    input.checkOut,
    rates,
    input.rateType,
  )
  if (!resolved.ok) {
    return { ok: false, code: resolved.code, error: resolved.error }
  }
  try {
    return {
      ok: true,
      amount: calculateStayTotal(
        resolved.rateType,
        input.checkIn,
        input.checkOut,
        rates.nightlyRate,
        rates.monthlyRate,
        rates.weeklyRate,
        rates.annualRate,
      ),
      currency: PMS_LIST_CURRENCY,
    }
  } catch {
    return { ok: false, code: 'INVALID_ANNUAL_DATES', error: 'Annual stay dates are invalid.' }
  }
}

export function buildPmsAuthoritativeEnquiryQuote(input: {
  checkIn: string
  checkOut: string
  nightlyRate: number
}): {
  cleaningFee: 0
  websiteServiceFee: 0
  accommodationSubtotal: number
  payableTotalKnown: false
} | { error: string; code: string } {
  const quote = calculateCategoryStayQuote(input)
  if (!quote.ok) return quote
  return {
    cleaningFee: 0,
    websiteServiceFee: 0,
    accommodationSubtotal: quote.amount,
    payableTotalKnown: false,
  }
}

export function compareEnquiryQuoteToPmsList(input: {
  enquiryNightlyRate: number
  enquiryTotal: number
  enquiryCurrency: string
  checkIn: string
  checkOut: string
  pmsNightlyRate: number | null
  pmsWeeklyRate?: number | null
  pmsMonthlyRate?: number | null
  pmsVerified: boolean
}): {
  pmsPriceStatus: 'verified' | 'missing' | 'stale'
  quoteMatchesPms: boolean | null
  pmsStaySubtotal: number | null
} {
  if (!input.pmsVerified || input.pmsNightlyRate == null || input.pmsNightlyRate <= 0) {
    return { pmsPriceStatus: 'missing', quoteMatchesPms: null, pmsStaySubtotal: null }
  }
  const quote = calculateCategoryStayQuote({
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    nightlyRate: input.pmsNightlyRate,
    weeklyRate: input.pmsWeeklyRate,
    monthlyRate: input.pmsMonthlyRate,
  })
  if (!quote.ok) {
    return { pmsPriceStatus: 'missing', quoteMatchesPms: null, pmsStaySubtotal: null }
  }
  const currencyOk = input.enquiryCurrency === PMS_LIST_CURRENCY
  const matches =
    currencyOk &&
    Math.abs(input.enquiryNightlyRate - input.pmsNightlyRate) < 0.009 &&
    Math.abs(input.enquiryTotal - quote.amount) < 0.009
  return {
    pmsPriceStatus: 'verified',
    quoteMatchesPms: matches,
    pmsStaySubtotal: quote.amount,
  }
}
