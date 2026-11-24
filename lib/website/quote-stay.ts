import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { resolveRoomRates, type RoomRates } from '@/lib/pricing/room-rates'
import { calculateStayTotal, roundMoney, type RateType } from '@/lib/pricing/stay-totals'
import { stayNights } from '@/lib/stays/helpers'
import { assertWebsiteEnquiryQuantity } from '@/lib/website/allocate-website-enquiry'
import { getWebsiteSyncSecret } from '@/lib/env'
import { selectWebsiteStayRateType } from '@/lib/pricing/website-stay-rate-basis'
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

const quoteRequestSchema = z.object({
  propertyId: catalogIdSchema,
  checkIn: dateSchema,
  checkOut: dateSchema,
  quantity: z.number().int().min(1).max(20).optional(),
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

export type CategoryRoomRateRow = {
  id: string
  nightly_rate: number | null
  weekly_rate: number | null
  monthly_rate: number | null
  status: string | null
}

export function parseWebsiteStayQuoteRequest(input: unknown) {
  return quoteRequestSchema.safeParse(input)
}

export function quoteWebsiteStayFromSnapshot(input: {
  propertyId: string
  hotelId: string
  categoryId: string
  checkIn: string
  checkOut: string
  quantity?: number
  categoryRates: RoomRates
  rooms: CategoryRoomRateRow[]
  secret: string
  now?: Date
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

  const resolved = resolveCategoryQuoteRates(input.categoryRates, input.rooms)
  if (!resolved.ok) return resolved
  const rates = resolved.rates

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

  const rateType = selectWebsiteStayRateType(nights, rates)
  if (rateType === 'weekly' && rates.weeklyRate <= 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Weekly rate is missing.' }
  }
  if (rateType === 'monthly' && rates.monthlyRate <= 0) {
    return { ok: false, code: 'MISSING_PRICE', error: 'Monthly rate is missing.' }
  }

  const accommodationSubtotal = roundMoney(
    calculateStayTotal(
      rateType,
      input.checkIn,
      input.checkOut,
      rates.nightlyRate,
      rates.monthlyRate,
      rates.weeklyRate,
    ),
  )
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

export function resolveCategoryQuoteRates(
  categoryRates: RoomRates,
  rooms: CategoryRoomRateRow[],
): { ok: true; rates: RoomRates } | { ok: false; code: string; error: string } {
  const categoryKey = rateKey(categoryRates)
  for (const room of rooms) {
    const effective = resolveRoomRates(room, {
      default_nightly_rate: categoryRates.nightlyRate,
      default_weekly_rate: categoryRates.weeklyRate,
      default_monthly_rate: categoryRates.monthlyRate,
    })
    if (rateKey(effective) !== categoryKey) {
      return {
        ok: false,
        code: 'AMBIGUOUS_RATES',
        error:
          'A room in this category has a rate override. Website quotes use category list rates only when every room matches those rates.',
      }
    }
  }
  return { ok: true, rates: categoryRates }
}

function rateKey(rates: RoomRates): string {
  return [
    roundMoney(rates.nightlyRate).toFixed(2),
    roundMoney(rates.weeklyRate).toFixed(2),
    roundMoney(rates.monthlyRate).toFixed(2),
  ].join('|')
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

  const { data: rooms, error: roomError } = await admin
    .from('rooms')
    .select('id, nightly_rate, weekly_rate, monthly_rate, status')
    .eq('hotel_id', map.hotel_id)
    .eq('category_id', map.room_category_id)
  if (roomError) return { ok: false, code: 'MAP_READ_FAILED', error: roomError.message }

  return quoteWebsiteStayFromSnapshot({
    propertyId: parsed.data.propertyId,
    hotelId: map.hotel_id,
    categoryId: map.room_category_id,
    checkIn: parsed.data.checkIn,
    checkOut: parsed.data.checkOut,
    quantity: parsed.data.quantity,
    categoryRates: resolveRoomRates(null, category),
    rooms: rooms ?? [],
    secret,
    now,
  })
}

function rateBasisLabel(rateType: RateType): string {
  if (rateType === 'monthly') return 'Monthly (prorated)'
  if (rateType === 'weekly') return 'Weekly (prorated)'
  return 'Nightly'
}
