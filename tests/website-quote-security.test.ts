import { describe, expect, it } from 'vitest'
import { authorizeWebsiteSync } from '@/lib/website/authorize'
import { websiteSyncPublicError } from '@/lib/website/http-error'
import { quoteWebsiteStayFromSnapshot } from '@/lib/website/quote-stay'
import { websiteStayQuoteMatchesFingerprint } from '@/lib/website/quote-fingerprint'

const SECRET = 'cp-a05-26-security-regression-secret'
const CATEGORY = {
  nightlyRate: 800,
  weeklyRate: 5000,
  monthlyRate: 18000,
  annualRate: 96000,
}

describe('website quote security regressions', () => {
  it('rejects unauthorized website sync requests', () => {
    const request = new Request('https://pms.example/api/website/quotes', {
      method: 'POST',
      headers: { authorization: 'Bearer wrong-secret-value!!' },
    })
    const previous = process.env.WEBSITE_SYNC_SECRET
    process.env.WEBSITE_SYNC_SECRET = SECRET
    try {
      expect(authorizeWebsiteSync(request)).toBe(false)
      expect(
        authorizeWebsiteSync(
          new Request('https://pms.example/api/website/quotes', {
            method: 'POST',
            headers: { authorization: `Bearer ${SECRET}` },
          }),
        ),
      ).toBe(true)
    } finally {
      if (previous == null) delete process.env.WEBSITE_SYNC_SECRET
      else process.env.WEBSITE_SYNC_SECRET = previous
    }
  })

  it('does not leak database errors on the website sync wire', () => {
    expect(websiteSyncPublicError('INSERT_FAILED', 'duplicate key value violates unique constraint')).toBe(
      'The reservation could not be updated.',
    )
    expect(websiteSyncPublicError('ROOM_UNAVAILABLE', 'Those dates are no longer available.')).toBe(
      'Those dates are no longer available.',
    )
  })

  it('binds hotel and category identity into the signed quote fingerprint', () => {
    const quoted = quoteWebsiteStayFromSnapshot({
      propertyId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      hotelId: '11111111-1111-4111-8111-111111111111',
      categoryId: '33333333-3333-4333-8333-333333333333',
      checkIn: '2028-06-01',
      checkOut: '2028-06-04',
      categoryRates: CATEGORY,
      secret: SECRET,
    })
    expect(quoted.ok).toBe(true)
    if (!quoted.ok) return
    expect(
      websiteStayQuoteMatchesFingerprint(
        {
          propertyId: quoted.quote.propertyId,
          hotelId: '99999999-9999-4999-8999-999999999999',
          categoryId: quoted.quote.categoryId,
          checkIn: quoted.quote.checkIn,
          checkOut: quoted.quote.checkOut,
          quantity: quoted.quote.quantity,
          rateType: quoted.quote.rateType,
          nightlyRate: quoted.quote.nightlyRate,
          weeklyRate: quoted.quote.weeklyRate,
          monthlyRate: quoted.quote.monthlyRate,
          annualRate: quoted.quote.annualRate,
          accommodationSubtotal: quoted.quote.accommodationSubtotal,
          currency: 'GHS',
        },
        quoted.quote.fingerprint,
        SECRET,
      ),
    ).toBe(false)
  })
})
