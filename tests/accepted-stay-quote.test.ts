import { describe, expect, it } from 'vitest'
import { annualBillingPeriodEnd } from '@/lib/pricing/stay-totals'
import { signWebsiteStayQuote } from '@/lib/website/quote-fingerprint'
import {
  resolveWebsiteEnquiryStayPricing,
  verifyAcceptedWebsiteStayQuote,
} from '@/lib/website/accepted-stay-quote'

const SECRET = 'cp-a05-26-accepted-quote-secret'
const PROPERTY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const HOTEL = '11111111-1111-4111-8111-111111111111'
const CATEGORY = '33333333-3333-4333-8333-333333333333'
const RATES = {
  nightlyRate: 800,
  weeklyRate: 5000,
  monthlyRate: 18000,
  annualRate: 96000,
}

describe('accepted website stay quotes', () => {
  it('stores a signed weekly quote without rewriting it as nightly', () => {
    const fingerprint = signWebsiteStayQuote(
      {
        propertyId: PROPERTY,
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn: '2028-06-01',
        checkOut: '2028-06-08',
        quantity: 1,
        rateType: 'weekly',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 96000,
        accommodationSubtotal: 5000,
        currency: 'GHS',
      },
      SECRET,
    )
    const priced = verifyAcceptedWebsiteStayQuote({
      propertyId: PROPERTY,
      hotelId: HOTEL,
      categoryId: CATEGORY,
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      quantity: 1,
      secret: SECRET,
      now: new Date('2026-11-14T12:00:00.000Z'),
      accepted: {
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn: '2028-06-01',
        checkOut: '2028-06-08',
        quantity: 1,
        rateType: 'weekly',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 96000,
        accommodationSubtotal: 5000,
        fingerprint,
        expiresAt: '2026-11-14T12:15:00.000Z',
      },
    })
    expect(priced).toMatchObject({
      ok: true,
      source: 'accepted_quote',
      rateType: 'weekly',
      totalAmount: 5000,
    })
  })

  it('stores a signed annual quote as the annual amount', () => {
    const checkIn = '2028-06-01'
    const checkOut = annualBillingPeriodEnd(checkIn)
    const fingerprint = signWebsiteStayQuote(
      {
        propertyId: PROPERTY,
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn,
        checkOut,
        quantity: 1,
        rateType: 'annual',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 96000,
        accommodationSubtotal: 96000,
        currency: 'GHS',
      },
      SECRET,
    )
    const priced = resolveWebsiteEnquiryStayPricing({
      propertyId: PROPERTY,
      hotelId: HOTEL,
      categoryId: CATEGORY,
      checkIn,
      checkOut,
      quantity: 1,
      categoryRates: RATES,
      secret: SECRET,
      now: new Date('2026-11-14T12:00:00.000Z'),
      acceptedQuote: {
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn,
        checkOut,
        quantity: 1,
        rateType: 'annual',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 96000,
        accommodationSubtotal: 96000,
        fingerprint,
        expiresAt: '2026-11-14T12:15:00.000Z',
      },
    })
    expect(priced).toMatchObject({
      ok: true,
      source: 'accepted_quote',
      rateType: 'annual',
      annualRate: 96000,
      totalAmount: 96000,
    })
  })

  it('rejects an expired or tampered accepted quote', () => {
    const fingerprint = signWebsiteStayQuote(
      {
        propertyId: PROPERTY,
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn: '2028-06-01',
        checkOut: '2028-06-04',
        quantity: 1,
        rateType: 'nightly',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 0,
        accommodationSubtotal: 2400,
        currency: 'GHS',
      },
      SECRET,
    )
    const expired = verifyAcceptedWebsiteStayQuote({
      propertyId: PROPERTY,
      hotelId: HOTEL,
      categoryId: CATEGORY,
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      quantity: 1,
      secret: SECRET,
      now: new Date('2026-11-14T12:20:00.000Z'),
      accepted: {
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn: '2028-06-01',
        checkOut: '2028-06-04',
        quantity: 1,
        rateType: 'nightly',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 0,
        accommodationSubtotal: 2400,
        fingerprint,
        expiresAt: '2026-11-14T12:15:00.000Z',
      },
    })
    expect(expired).toMatchObject({ ok: false, code: 'QUOTE_EXPIRED' })

    const tampered = verifyAcceptedWebsiteStayQuote({
      propertyId: PROPERTY,
      hotelId: HOTEL,
      categoryId: CATEGORY,
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      quantity: 1,
      secret: SECRET,
      now: new Date('2026-11-14T12:00:00.000Z'),
      accepted: {
        hotelId: HOTEL,
        categoryId: CATEGORY,
        checkIn: '2028-06-01',
        checkOut: '2028-06-04',
        quantity: 1,
        rateType: 'nightly',
        nightlyRate: 800,
        weeklyRate: 5000,
        monthlyRate: 18000,
        annualRate: 0,
        accommodationSubtotal: 1,
        fingerprint,
        expiresAt: '2026-11-14T12:15:00.000Z',
      },
    })
    expect(tampered).toMatchObject({ ok: false, code: 'INVALID_QUOTE' })
  })

  it('falls back to category list pricing with weekly basis for 7-night stays', () => {
    const priced = resolveWebsiteEnquiryStayPricing({
      propertyId: PROPERTY,
      hotelId: HOTEL,
      categoryId: CATEGORY,
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      quantity: 1,
      categoryRates: RATES,
    })
    expect(priced).toMatchObject({
      ok: true,
      source: 'category_list',
      rateType: 'weekly',
      totalAmount: 5000,
    })
  })
})
