import { createHmac, timingSafeEqual } from 'node:crypto'
import { roundMoney, type RateType } from '@/lib/pricing/stay-totals'

export type WebsiteStayQuoteFingerprintInput = {
  propertyId: string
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
  currency: 'GHS'
}

export function websiteStayQuoteCanonical(input: WebsiteStayQuoteFingerprintInput): string {
  return [
    input.propertyId,
    input.hotelId,
    input.categoryId,
    input.checkIn,
    input.checkOut,
    String(input.quantity),
    input.rateType,
    moneyToken(input.nightlyRate),
    moneyToken(input.weeklyRate),
    moneyToken(input.monthlyRate),
    moneyToken(input.annualRate),
    moneyToken(input.accommodationSubtotal),
    input.currency,
  ].join('|')
}

export function signWebsiteStayQuote(
  input: WebsiteStayQuoteFingerprintInput,
  secret: string,
): string {
  return createHmac('sha256', secret).update(websiteStayQuoteCanonical(input)).digest('hex')
}

export function websiteStayQuoteMatchesFingerprint(
  input: WebsiteStayQuoteFingerprintInput,
  fingerprint: string,
  secret: string,
): boolean {
  if (!fingerprint || !secret) return false
  const expected = signWebsiteStayQuote(input, secret)
  const left = Buffer.from(expected, 'utf8')
  const right = Buffer.from(fingerprint, 'utf8')
  if (left.length !== right.length) return false
  return timingSafeEqual(left, right)
}

function moneyToken(value: number): string {
  return roundMoney(value).toFixed(2)
}
