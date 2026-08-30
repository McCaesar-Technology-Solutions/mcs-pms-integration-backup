import { describe, expect, it } from 'vitest'
import {
  phoneDigits,
  hasPhoneNumber,
  telHref,
  toE164,
  whatsAppHref,
  phoneSchema,
  guestPortalWhatsAppMessage,
} from '@/lib/phone'

describe('phoneDigits', () => {
  it('strips all non-digit characters', () => {
    expect(phoneDigits('+233 (24) 123-4567')).toBe('233241234567')
    expect(phoneDigits('024 123 4567')).toBe('0241234567')
  })
})

describe('hasPhoneNumber', () => {
  it('detects presence of a trimmed value', () => {
    expect(hasPhoneNumber('024')).toBe(true)
    expect(hasPhoneNumber('   ')).toBe(false)
    expect(hasPhoneNumber(null)).toBe(false)
    expect(hasPhoneNumber(undefined)).toBe(false)
  })
})

describe('telHref / whatsAppHref', () => {
  it('builds tel and wa.me links from E.164 digits', () => {
    expect(telHref('024 123 4567')).toBe('tel:+233241234567')
    expect(whatsAppHref('+233241234567')).toBe('https://wa.me/233241234567')
  })

  it('opens the guest chat for local Ghana numbers (not a generic WhatsApp home)', () => {
    expect(whatsAppHref('0241234567')).toBe('https://wa.me/233241234567')
    expect(whatsAppHref('241234567', 'Hi there')).toBe(
      'https://wa.me/233241234567?text=Hi%20there',
    )
  })

  it('encodes an optional WhatsApp message', () => {
    expect(whatsAppHref('+233241234567', 'Hi there')).toBe(
      'https://wa.me/233241234567?text=Hi%20there',
    )
  })

  it('returns empty string when there are no digits', () => {
    expect(telHref('abc')).toBe('')
    expect(whatsAppHref('---')).toBe('')
  })
})

describe('toE164 (Ghana)', () => {
  it('converts a local 0-prefixed number', () => {
    expect(toE164('024 123 4567')).toBe('+233241234567')
  })

  it('adds the country code to a bare 9-10 digit number', () => {
    expect(toE164('241234567')).toBe('+233241234567')
  })

  it('keeps an already-normalized number', () => {
    expect(toE164('+233241234567')).toBe('+233241234567')
  })

  it('returns empty string for empty input', () => {
    expect(toE164('')).toBe('')
  })
})

describe('phoneSchema', () => {
  it('requires at least 9 digits', () => {
    expect(phoneSchema.safeParse('0241234567').success).toBe(true)
    expect(phoneSchema.safeParse('123').success).toBe(false)
    expect(phoneSchema.safeParse('').success).toBe(false)
  })
})

describe('guest portal WhatsApp chat', () => {
  it('builds a wa.me link to the guest, not a number-less picker', () => {
    const message = guestPortalWhatsAppMessage({
      guestName: 'Ama',
      roomNumber: '12',
      pin: '4821',
      url: 'https://example.com/guest/enter?t=abc',
    })
    expect(whatsAppHref('0241234567', message)).toMatch(
      /^https:\/\/wa\.me\/233241234567\?text=/,
    )
    expect(whatsAppHref('0241234567', message)).not.toContain('wa.me/?text')
  })
})
