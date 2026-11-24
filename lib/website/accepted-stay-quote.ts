import { getWebsiteSyncSecret } from '@/lib/env'
import type { RoomRates } from '@/lib/pricing/room-rates'
import { selectWebsiteStayRateType } from '@/lib/pricing/website-stay-rate-basis'
import {
  AnnualBillingPeriodError,
  calculateStayTotal,
  roundMoney,
  type RateType,
} from '@/lib/pricing/stay-totals'
import { websiteStayQuoteMatchesFingerprint } from '@/lib/website/quote-fingerprint'

const rateTypeSchema = new Set<RateType>(['nightly', 'weekly', 'monthly', 'annual'])

export type AcceptedWebsiteStayQuoteInput = {
  hotelId: string
  categoryId: string
  checkIn: string
  checkOut: string
  quantity: number
  rateType: RateType
  nightlyRate: number
  weeklyRate: number
  monthlyRate: number
  annualRate: number
  accommodationSubtotal: number
  fingerprint: string
  expiresAt: string
}

export type WebsiteEnquiryStayPricing =
  | {
      ok: true
      source: 'accepted_quote' | 'category_list'
      rateType: RateType
      nightlyRate: number
      weeklyRate: number
      monthlyRate: number
      annualRate: number
      totalAmount: number
    }
  | { ok: false; code: string; error: string }

export function parseAcceptedWebsiteStayQuote(
  raw: unknown,
): AcceptedWebsiteStayQuoteInput | null {
  if (!raw || typeof raw !== 'object') return null
  const body = raw as Record<string, unknown>
  if (typeof body.hotelId !== 'string' || typeof body.categoryId !== 'string') return null
  if (typeof body.checkIn !== 'string' || typeof body.checkOut !== 'string') return null
  if (typeof body.fingerprint !== 'string' || typeof body.expiresAt !== 'string') return null
  if (typeof body.rateType !== 'string' || !rateTypeSchema.has(body.rateType as RateType)) {
    return null
  }
  const quantity = body.quantity === undefined ? 1 : body.quantity
  if (quantity !== 1) return null
  const nightlyRate = asMoney(body.nightlyRate)
  const weeklyRate = asMoney(body.weeklyRate)
  const monthlyRate = asMoney(body.monthlyRate)
  const annualRate = asMoney(body.annualRate)
  const accommodationSubtotal = asMoney(body.accommodationSubtotal)
  if (
    nightlyRate == null ||
    weeklyRate == null ||
    monthlyRate == null ||
    annualRate == null ||
    accommodationSubtotal == null
  ) {
    return null
  }
  return {
    hotelId: body.hotelId,
    categoryId: body.categoryId,
    checkIn: body.checkIn,
    checkOut: body.checkOut,
    quantity: 1,
    rateType: body.rateType as RateType,
    nightlyRate,
    weeklyRate,
    monthlyRate,
    annualRate,
    accommodationSubtotal,
    fingerprint: body.fingerprint,
    expiresAt: body.expiresAt,
  }
}

/**
 * Prefer a signed website stay quote. Otherwise price from category list rates
 * with the same channel rate-basis policy used by /api/website/quotes.
 * Never rewrite an accepted weekly/monthly/annual quote as nightly × nights.
 */
export function resolveWebsiteEnquiryStayPricing(input: {
  propertyId: string
  hotelId: string
  categoryId: string | null
  checkIn: string
  checkOut: string
  quantity: number
  categoryRates: RoomRates
  acceptedQuote?: AcceptedWebsiteStayQuoteInput | null
  secret?: string | null
  now?: Date
}): WebsiteEnquiryStayPricing {
  if (!input.categoryId) {
    return {
      ok: false,
      code: 'UNMAPPED',
      error: 'This listing is not linked to a PMS category.',
    }
  }

  if (input.acceptedQuote) {
    return verifyAcceptedWebsiteStayQuote({
      propertyId: input.propertyId,
      hotelId: input.hotelId,
      categoryId: input.categoryId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      quantity: input.quantity,
      accepted: input.acceptedQuote,
      secret: input.secret ?? getWebsiteSyncSecret(),
      now: input.now,
    })
  }

  return priceFromCategoryListRates({
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    rates: input.categoryRates,
  })
}

export function verifyAcceptedWebsiteStayQuote(input: {
  propertyId: string
  hotelId: string
  categoryId: string
  checkIn: string
  checkOut: string
  quantity: number
  accepted: AcceptedWebsiteStayQuoteInput
  secret?: string | null
  now?: Date
}): WebsiteEnquiryStayPricing {
  const secret = input.secret ?? getWebsiteSyncSecret()
  if (!secret) {
    return { ok: false, code: 'UNCONFIGURED', error: 'Website quote signing is not configured.' }
  }
  const accepted = input.accepted
  if (accepted.quantity !== 1 || input.quantity !== 1) {
    return {
      ok: false,
      code: 'QUANTITY_UNSUPPORTED',
      error: 'This stay is requested as a single unit.',
    }
  }
  if (
    accepted.hotelId !== input.hotelId ||
    accepted.categoryId !== input.categoryId ||
    accepted.checkIn !== input.checkIn ||
    accepted.checkOut !== input.checkOut
  ) {
    return {
      ok: false,
      code: 'QUOTE_MISMATCH',
      error: 'The accepted quote does not match this listing stay.',
    }
  }
  const expiresAt = Date.parse(accepted.expiresAt)
  const now = (input.now ?? new Date()).getTime()
  if (!Number.isFinite(expiresAt) || expiresAt <= now) {
    return { ok: false, code: 'QUOTE_EXPIRED', error: 'The accepted stay quote has expired.' }
  }
  const fingerprintOk = websiteStayQuoteMatchesFingerprint(
    {
      propertyId: input.propertyId,
      hotelId: accepted.hotelId,
      categoryId: accepted.categoryId,
      checkIn: accepted.checkIn,
      checkOut: accepted.checkOut,
      quantity: 1,
      rateType: accepted.rateType,
      nightlyRate: accepted.nightlyRate,
      weeklyRate: accepted.weeklyRate,
      monthlyRate: accepted.monthlyRate,
      annualRate: accepted.annualRate,
      accommodationSubtotal: accepted.accommodationSubtotal,
      currency: 'GHS',
    },
    accepted.fingerprint,
    secret,
  )
  if (!fingerprintOk) {
    return { ok: false, code: 'INVALID_QUOTE', error: 'The accepted stay quote signature is invalid.' }
  }
  if (!(accepted.accommodationSubtotal > 0)) {
    return { ok: false, code: 'INVALID_QUOTE', error: 'The accepted stay quote has no accommodation total.' }
  }

  return {
    ok: true,
    source: 'accepted_quote',
    rateType: accepted.rateType,
    nightlyRate: roundMoney(accepted.nightlyRate),
    weeklyRate: roundMoney(accepted.weeklyRate),
    monthlyRate: roundMoney(accepted.monthlyRate),
    annualRate: roundMoney(accepted.annualRate),
    totalAmount: roundMoney(accepted.accommodationSubtotal),
  }
}

function priceFromCategoryListRates(input: {
  checkIn: string
  checkOut: string
  rates: RoomRates
}): WebsiteEnquiryStayPricing {
  if (input.rates.nightlyRate <= 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Category nightly rate is missing.' }
  }
  const rateType = selectWebsiteStayRateType(input.checkIn, input.checkOut, input.rates)
  try {
    const totalAmount = roundMoney(
      calculateStayTotal(
        rateType,
        input.checkIn,
        input.checkOut,
        input.rates.nightlyRate,
        input.rates.monthlyRate,
        input.rates.weeklyRate,
        input.rates.annualRate,
      ),
    )
    return {
      ok: true,
      source: 'category_list',
      rateType,
      nightlyRate: roundMoney(input.rates.nightlyRate),
      weeklyRate: roundMoney(input.rates.weeklyRate),
      monthlyRate: roundMoney(input.rates.monthlyRate),
      annualRate: roundMoney(input.rates.annualRate),
      totalAmount,
    }
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) {
      return { ok: false, code: 'INVALID_ANNUAL_DATES', error: error.message }
    }
    throw error
  }
}

function asMoney(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  return roundMoney(value)
}
