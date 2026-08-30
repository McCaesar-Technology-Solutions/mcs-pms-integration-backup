import { describe, expect, it } from 'vitest'
import {
  googleReviewLabelForHotelName,
  googleReviewPropertyForHotelName,
  googleReviewUrlForHotelName,
  MOJO_GOOGLE_REVIEW_URLS,
} from '@/lib/marketing/mojo-socials'

describe('mojo-socials Google review picker', () => {
  it('maps annex hotel names to the Annex Google profile', () => {
    expect(googleReviewPropertyForHotelName('Mojo Apartment Annex, Tema Com 26')).toBe('annex')
    expect(googleReviewUrlForHotelName('MOJO ANNEX')).toBe(MOJO_GOOGLE_REVIEW_URLS.annex)
    expect(googleReviewLabelForHotelName('annex house')).toBe('Mojo Apartment Annex, Tema Com 26')
  })

  it('defaults other properties to Main', () => {
    expect(googleReviewPropertyForHotelName('Mojo Apartments, Main')).toBe('main')
    expect(googleReviewUrlForHotelName('Mojo Apartments')).toBe(MOJO_GOOGLE_REVIEW_URLS.main)
    expect(googleReviewLabelForHotelName('Community 26')).toBe('Mojo Apartments, Main')
  })
})
