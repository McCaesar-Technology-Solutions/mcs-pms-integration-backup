import { describe, expect, it } from 'vitest'
import { selectWebsiteStayRateType } from '@/lib/pricing/website-stay-rate-basis'
import { annualBillingPeriodEnd, calculateStayTotal } from '@/lib/pricing/stay-totals'
import {
  parseWebsiteStayQuoteRequest,
  quoteWebsiteStayFromSnapshot,
  WEBSITE_STAY_QUOTE_TTL_MS,
} from '@/lib/website/quote-stay'
import { websiteStayQuoteMatchesFingerprint } from '@/lib/website/quote-fingerprint'
import { WEBSITE_ENQUIRY_QUANTITY } from '@/lib/website/allocate-website-enquiry'

const SECRET = 'cp-a05-19-quote-secret-at-least-16'
const CATEGORY = {
  nightlyRate: 800,
  weeklyRate: 5000,
  monthlyRate: 18000,
  annualRate: 0,
}

const ANNUAL_CATEGORY = {
  ...CATEGORY,
  annualRate: 96000,
}

describe('website stay quotes', () => {
  it('quotes 3 nights at the nightly rate', () => {
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
      now: new Date('2026-11-14T12:00:00.000Z'),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.accommodationSubtotal).toBe(2400)
    expect(result.quote.rateType).toBe('nightly')
    expect(result.quote.annualRate).toBe(0)
    expect(result.quote.cleaningFee).toBe(0)
    expect(result.quote.websiteServiceFee).toBe(0)
    expect(result.quote.payableTotalKnown).toBe(false)
    expect(result.quote.inventoryHeld).toBe(false)
    expect(result.quote.quantity).toBe(WEBSITE_ENQUIRY_QUANTITY)
    expect(result.quote.expiresAt).toBe(
      new Date(Date.parse('2026-11-14T12:00:00.000Z') + WEBSITE_STAY_QUOTE_TTL_MS).toISOString(),
    )
    expect(
      websiteStayQuoteMatchesFingerprint(
        {
          propertyId: result.quote.propertyId,
          hotelId: result.quote.hotelId,
          categoryId: result.quote.categoryId,
          checkIn: result.quote.checkIn,
          checkOut: result.quote.checkOut,
          quantity: result.quote.quantity,
          rateType: result.quote.rateType,
          nightlyRate: result.quote.nightlyRate,
          weeklyRate: result.quote.weeklyRate,
          monthlyRate: result.quote.monthlyRate,
          annualRate: result.quote.annualRate,
          accommodationSubtotal: result.quote.accommodationSubtotal,
          currency: 'GHS',
        },
        result.quote.fingerprint,
        SECRET,
      ),
    ).toBe(true)
  })

  it('quotes 7 nights at the weekly rate using calculateStayTotal', () => {
    expect(selectWebsiteStayRateType('2028-06-01', '2028-06-08', CATEGORY)).toBe('weekly')
    expect(calculateStayTotal('weekly', '2028-06-01', '2028-06-08', 800, 18000, 5000)).toBe(5000)
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.rateType).toBe('weekly')
    expect(result.quote.accommodationSubtotal).toBe(5000)
  })

  it('quotes 30 nights at the monthly rate using calculateStayTotal', () => {
    expect(calculateStayTotal('monthly', '2028-06-01', '2028-07-01', 800, 18000, 5000)).toBe(18000)
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-07-01',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.rateType).toBe('monthly')
    expect(result.quote.accommodationSubtotal).toBe(18000)
  })

  it('quotes an exact one-year stay at the annual amount only when annual is requested', () => {
    const checkIn = '2028-06-01'
    const checkOut = annualBillingPeriodEnd(checkIn)
    // Exact-year dates alone must not auto-select annual (staff/guest explicit rule).
    expect(selectWebsiteStayRateType(checkIn, checkOut, ANNUAL_CATEGORY)).toBe('monthly')
    expect(
      calculateStayTotal('annual', checkIn, checkOut, 800, 18000, 5000, 96000),
    ).toBe(96000)
    const inferred = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn,
      checkOut,
      categoryRates: ANNUAL_CATEGORY,
      secret: SECRET,
    })
    expect(inferred.ok).toBe(true)
    if (!inferred.ok) return
    expect(inferred.quote.rateType).toBe('monthly')

    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn,
      checkOut,
      categoryRates: ANNUAL_CATEGORY,
      secret: SECRET,
      rateType: 'annual',
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.rateType).toBe('annual')
    expect(result.quote.rateBasisLabel).toBe('Annual')
    expect(result.quote.annualRate).toBe(96000)
    expect(result.quote.accommodationSubtotal).toBe(96000)
  })

  it('does not select annual for a shorter stay even when an annual rate exists', () => {
    expect(selectWebsiteStayRateType('2028-06-01', '2028-06-04', ANNUAL_CATEGORY)).toBe('nightly')
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: ANNUAL_CATEGORY,
      secret: SECRET,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.rateType).toBe('nightly')
    expect(result.quote.accommodationSubtotal).toBe(2400)
  })

  it('rejects explicit annual when the category has no annual rate without substituting monthly', () => {
    const checkIn = '2028-06-01'
    const checkOut = annualBillingPeriodEnd(checkIn)
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn,
      checkOut,
      categoryRates: CATEGORY,
      secret: SECRET,
      rateType: 'annual',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.code).toBe('MISSING_PRICE')
  })

  it('changes fingerprint when only the annual rate changes', () => {
    const checkIn = '2028-06-01'
    const checkOut = annualBillingPeriodEnd(checkIn)
    const first = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn,
      checkOut,
      categoryRates: ANNUAL_CATEGORY,
      secret: SECRET,
      rateType: 'annual',
    })
    const second = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn,
      checkOut,
      categoryRates: { ...ANNUAL_CATEGORY, annualRate: 99000 },
      secret: SECRET,
      rateType: 'annual',
    })
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(first.quote.fingerprint).not.toBe(second.quote.fingerprint)
    expect(second.quote.accommodationSubtotal).toBe(99000)
  })

  it('keeps the same fingerprint when only issuedAt changes', () => {
    const first = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
      now: new Date('2026-11-14T12:00:00.000Z'),
    })
    const second = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
      now: new Date('2026-11-14T12:01:00.000Z'),
    })
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(first.quote.fingerprint).toBe(second.quote.fingerprint)
    expect(first.quote.issuedAt).not.toBe(second.quote.issuedAt)
  })

  it('changes fingerprint when only the weekly rate changes', () => {
    const first = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    const second = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      categoryRates: { ...CATEGORY, weeklyRate: 5600 },
      secret: SECRET,
    })
    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(first.quote.nightlyRate).toBe(second.quote.nightlyRate)
    expect(first.quote.fingerprint).not.toBe(second.quote.fingerprint)
    expect(second.quote.accommodationSubtotal).toBe(5600)
  })

  it('quotes from category rates even when historical room columns differ', () => {
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.nightlyRate).toBe(800)
    expect(result.quote.accommodationSubtotal).toBe(2400)
  })

  it('rejects quantity greater than one', () => {
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      quantity: 2,
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(result).toMatchObject({ ok: false, code: 'QUANTITY_UNSUPPORTED' })
  })

  it('accepts catalog UUID-shaped website property ids', () => {
    const parsed = parseWebsiteStayQuoteRequest({
      propertyId: '22222222-2222-2222-2222-222222222206',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      quantity: 1,
    })
    expect(parsed.success).toBe(true)
  })

  it('does not treat a 3-night stay as weekly proration', () => {
    const result = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.quote.accommodationSubtotal).not.toBe(
      calculateStayTotal('weekly', '2028-06-01', '2028-06-04', 800, 18000, 5000),
    )
  })
})
