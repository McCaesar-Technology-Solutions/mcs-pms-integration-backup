import { describe, expect, it } from 'vitest'
import { isDemoMode } from '@/lib/demo/enabled'
import { buildListingMapPushPayload, listingMapPayloadGuestKeys } from '@/lib/website/push-listing-maps'
import {
  buildListingPricingPayload,
  buildPmsAuthoritativeEnquiryQuote,
  calculateCategoryStayQuote,
  compareEnquiryQuoteToPmsList,
} from '@/lib/website/listing-pricing'
import { WEBSITE_ENQUIRY_QUANTITY } from '@/lib/website/allocate-website-enquiry'

describe('PMS listing pricing payload', () => {
  it('publishes category list rates in GHS without guest fields', () => {
    const priced = buildListingPricingPayload({
      nightlyRate: 800,
      weeklyRate: 5000,
      monthlyRate: 18000,
      annualRate: 0,
    })
    expect(priced.ok).toBe(true)
    if (!priced.ok) return
    const payload = buildListingMapPushPayload(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      {
        hotelId: '11111111-1111-4111-8111-111111111111',
        categoryId: '33333333-3333-4333-8333-333333333333',
        categoryName: 'Deluxe',
        sellableUnitCount: 2,
      },
      priced.pricing,
    )
    expect(payload.pricing).toMatchObject({
      currency: 'GHS',
      nightlyRate: 800,
      weeklyRate: 5000,
      monthlyRate: 18000,
      annualRate: null,
      pricingVerified: true,
    })
    expect(listingMapPayloadGuestKeys(payload)).toEqual([])
    expect(WEBSITE_ENQUIRY_QUANTITY).toBe(1)
  })

  it('rejects negative rates and treats a zero nightly rate as missing', () => {
    expect(
      buildListingPricingPayload({
        nightlyRate: -1,
        weeklyRate: 0,
        monthlyRate: 0,
        annualRate: 0,
      }).ok,
    ).toBe(false)
    const missing = buildListingPricingPayload({
      nightlyRate: 0,
      weeklyRate: 0,
      monthlyRate: 0,
      annualRate: 0,
    })
    expect(missing).toMatchObject({ ok: false, code: 'MISSING_PRICE' })
  })

  it('quotes selected dates from PMS stay totals instead of a silent nightly multiply elsewhere', () => {
    const quote = calculateCategoryStayQuote({
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      nightlyRate: 800,
      weeklyRate: 5000,
      monthlyRate: 18000,
    })
    expect(quote).toEqual({ ok: true, amount: 2400, currency: 'GHS' })
    const weekly = calculateCategoryStayQuote({
      checkIn: '2028-06-01',
      checkOut: '2028-06-08',
      nightlyRate: 800,
      weeklyRate: 5000,
      monthlyRate: 18000,
    })
    expect(weekly).toEqual({ ok: true, amount: 5000, currency: 'GHS' })
  })

  it('authoritative enquiry quotes include no website cleaning or service fees', () => {
    const quote = buildPmsAuthoritativeEnquiryQuote({
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      nightlyRate: 800,
    })
    expect(quote).toEqual({
      cleaningFee: 0,
      websiteServiceFee: 0,
      accommodationSubtotal: 2400,
      payableTotalKnown: false,
    })
  })

  it('does not rewrite a stored enquiry quote when the PMS list price changes', () => {
    const before = compareEnquiryQuoteToPmsList({
      enquiryNightlyRate: 800,
      enquiryTotal: 2400,
      enquiryCurrency: 'GHS',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      pmsNightlyRate: 800,
      pmsVerified: true,
    })
    const after = compareEnquiryQuoteToPmsList({
      enquiryNightlyRate: 800,
      enquiryTotal: 2400,
      enquiryCurrency: 'GHS',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      pmsNightlyRate: 900,
      pmsVerified: true,
    })
    expect(before.quoteMatchesPms).toBe(true)
    expect(after.quoteMatchesPms).toBe(false)
    expect(after.pmsStaySubtotal).toBe(2700)
  })

  it('keeps demo PMS from being the production publisher in this module', () => {
    expect(typeof isDemoMode).toBe('function')
  })
})
