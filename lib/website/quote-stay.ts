import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { resolveRoomRates, type RoomRates } from '@/lib/pricing/room-rates'
import {
  AnnualBillingPeriodError,
  ANNUAL_PERIOD_MESSAGE,
  calculateStayTotal,
  roundMoney,
  type RateType,
} from '@/lib/pricing/stay-totals'
import { stayNights } from '@/lib/stays/helpers'
import { assertWebsiteEnquiryQuantity } from '@/lib/website/allocate-website-enquiry'
import { getWebsiteSyncSecret } from '@/lib/env'
import { resolveWebsiteStayRateType } from '@/lib/pricing/website-stay-rate-basis'
import {
  signWebsiteStayQuote,
  type WebsiteStayQuoteFingerprintInput,
} from '@/lib/website/quote-fingerprint'

export const WEBSITE_STAY_QUOTE_TTL_MS = 15 * 60 * 1000
export const WEBSITE_STAY_QUOTE_CURRENCY = 'GHS' as const
export const WEBSITE_STAY_TAX_DISCLOSURE =
  'GRA hospitality taxes and other hotel charges are calculated by the PMS at checkout. They are not included in this accommodation subtotal, which is not the final payable total.'

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
/** Catalog ids are UUID-shaped; they are not always RFC version-4. */
const catalogIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Invalid UUID',
  )

const rateTypeSchema = z.enum(['nightly', 'weekly', 'monthly', 'annual'])

const quoteRequestSchema = z.object({
  propertyId: catalogIdSchema,
  checkIn: dateSchema,
  checkOut: dateSchema,
  quantity: z.number().int().min(1).max(20).optional(),
  /** Explicit guest/staff rate-plan choice. Annual is never inferred from dates alone. */
  rateType: rateTypeSchema.optional(),
})

export type WebsiteStayQuoteRequest = z.infer<typeof quoteRequestSchema>

export type WebsiteStayQuote = {
  currency: typeof WEBSITE_STAY_QUOTE_CURRENCY
  propertyId: string
  hotelId: string
  categoryId: string
  checkIn: string
  checkOut: string
  quantity: 1
  nights: number
  rateType: RateType
  rateBasisLabel: string
  nightlyRate: number
  weeklyRate: number
  monthlyRate: number
  annualRate: number
  accommodationSubtotal: number
  cleaningFee: 0
  websiteServiceFee: 0
  payableTotalKnown: false
  taxesUnresolved: true
  taxDisclosure: string
  inventoryHeld: false
  issuedAt: string
  expiresAt: string
  fingerprint: string
}

export type WebsiteStayQuoteResult =
  | { ok: true; quote: WebsiteStayQuote }
  | { ok: false; code: string; error: string }

export function parseWebsiteStayQuoteRequest(input: unknown) {
  return quoteRequestSchema.safeParse(input)
}

/**
 * Website quotes use accommodation-category list rates only.
 * Historical room rate columns are ignored and never treated as current prices.
 */
export function quoteWebsiteStayFromSnapshot(input: {
  propertyId: string
  hotelId: string
  categoryId: string
  checkIn: string
  checkOut: string
  quantity?: number
  categoryRates: RoomRates
  secret: string
  now?: Date
  /** When set, annual/weekly/monthly/nightly must be an explicit choice. */
  rateType?: RateType
}): WebsiteStayQuoteResult {
  if (input.checkOut <= input.checkIn) {
    return { ok: false, code: 'INVALID_DATES', error: 'Check-out must be after check-in.' }
  }
  const quantity = assertWebsiteEnquiryQuantity(input.quantity)
  if (!quantity.ok) return quantity

  const nights = stayNights(input.checkIn, input.checkOut)
  if (nights < 1) {
    return { ok: false, code: 'INVALID_DATES', error: 'Check-out must be after check-in.' }
  }

  const rates = input.categoryRates

  if (rates.nightlyRate <= 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Category nightly rate is missing.' }
  }
  if (
    rates.nightlyRate < 0 ||
    rates.weeklyRate < 0 ||
    rates.monthlyRate < 0 ||
    rates.annualRate < 0
  ) {
    return { ok: false, code: 'INVALID_PRICE', error: 'Rates cannot be negative.' }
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
  const rateType = resolved.rateType

  let accommodationSubtotal: number
  try {
    accommodationSubtotal = roundMoney(
      calculateStayTotal(
        rateType,
        input.checkIn,
        input.checkOut,
        rates.nightlyRate,
        rates.monthlyRate,
        rates.weeklyRate,
        rates.annualRate,
      ),
    )
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) {
      return { ok: false, code: 'INVALID_ANNUAL_DATES', error: ANNUAL_PERIOD_MESSAGE }
    }
    throw error
  }
  const now = input.now ?? new Date()
  const issuedAt = now.toISOString()
  const expiresAt = new Date(now.getTime() + WEBSITE_STAY_QUOTE_TTL_MS).toISOString()
  const fingerprintInput: WebsiteStayQuoteFingerprintInput = {
    propertyId: input.propertyId,
    hotelId: input.hotelId,
    categoryId: input.categoryId,
    checkIn: input.checkIn,
    checkOut: input.checkOut,
    quantity: quantity.quantity,
    rateType,
    nightlyRate: roundMoney(rates.nightlyRate),
    weeklyRate: roundMoney(rates.weeklyRate),
    monthlyRate: roundMoney(rates.monthlyRate),
    annualRate: roundMoney(rates.annualRate),
    accommodationSubtotal,
    currency: WEBSITE_STAY_QUOTE_CURRENCY,
  }

  return {
    ok: true,
    quote: {
      currency: WEBSITE_STAY_QUOTE_CURRENCY,
      propertyId: input.propertyId,
      hotelId: input.hotelId,
      categoryId: input.categoryId,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      quantity: 1,
      nights,
      rateType,
      rateBasisLabel: rateBasisLabel(rateType),
      nightlyRate: fingerprintInput.nightlyRate,
      weeklyRate: fingerprintInput.weeklyRate,
      monthlyRate: fingerprintInput.monthlyRate,
      annualRate: fingerprintInput.annualRate,
      accommodationSubtotal,
      cleaningFee: 0,
      websiteServiceFee: 0,
      payableTotalKnown: false,
      taxesUnresolved: true,
      taxDisclosure: WEBSITE_STAY_TAX_DISCLOSURE,
      inventoryHeld: false,
      issuedAt,
      expiresAt,
      fingerprint: signWebsiteStayQuote(fingerprintInput, input.secret),
    },
  }
}

export async function quoteWebsiteStay(
  admin: SupabaseClient,
  raw: unknown,
  secret = getWebsiteSyncSecret(),
  now = new Date(),
): Promise<WebsiteStayQuoteResult> {
  const parsed = quoteRequestSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      code: 'INVALID',
      error: parsed.error.issues[0]?.message ?? 'Invalid quote request.',
    }
  }
  if (!secret) {
    return { ok: false, code: 'UNCONFIGURED', error: 'Website quote signing is not configured.' }
  }

  const { data: map, error: mapError } = await admin
    .from('website_listing_maps')
    .select('hotel_id, room_category_id, is_active')
    .eq('website_property_id', parsed.data.propertyId)
    .maybeSingle()
  if (mapError) return { ok: false, code: 'MAP_READ_FAILED', error: mapError.message }
  if (!map || !map.is_active || !map.room_category_id) {
    return {
      ok: false,
      code: 'UNMAPPED',
      error: 'This listing is not linked to a PMS category.',
    }
  }

  const { data: category, error: categoryError } = await admin
    .from('room_categories')
    .select(
      'id, hotel_id, default_nightly_rate, default_weekly_rate, default_monthly_rate, default_annual_rate',
    )
    .eq('id', map.room_category_id)
    .maybeSingle()
  if (categoryError) return { ok: false, code: 'MAP_READ_FAILED', error: categoryError.message }
  if (!category || category.hotel_id !== map.hotel_id) {
    return {
      ok: false,
      code: 'UNMAPPED',
      error: 'The mapped category does not belong to this hotel.',
    }
  }

  return quoteWebsiteStayFromSnapshot({
    propertyId: parsed.data.propertyId,
    hotelId: map.hotel_id,
    categoryId: map.room_category_id,
    checkIn: parsed.data.checkIn,
    checkOut: parsed.data.checkOut,
    quantity: parsed.data.quantity,
    categoryRates: resolveRoomRates(null, category),
    secret,
    now,
    rateType: parsed.data.rateType,
  })
}

function rateBasisLabel(rateType: RateType): string {
  if (rateType === 'annual') return 'Annual'
  if (rateType === 'monthly') return 'Monthly (prorated)'
  if (rateType === 'weekly') return 'Weekly (prorated)'
  return 'Nightly'
}
