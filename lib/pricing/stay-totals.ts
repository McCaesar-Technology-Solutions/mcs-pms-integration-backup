import { stayNights } from '@/lib/stays/helpers'

export type RateType = 'nightly' | 'weekly' | 'monthly' | 'annual'

const DAYS_PER_WEEK = 7
const DAYS_PER_MONTH = 30
/**
 * Fixed civil year, matching weekly ÷ 7 and monthly ÷ 30.
 * Not a calendar year and not 12 × 30. Leap days do not change the divisor.
 */
export const DAYS_PER_YEAR = 365

/** Stay total — period rates prorate daily (rate ÷ period days × nights). */
export function calculateStayTotal(
  rateType: RateType,
  checkIn: string,
  checkOut: string,
  nightlyRate: number,
  monthlyRate: number,
  weeklyRate = 0,
  annualRate = 0,
): number {
  const nights = stayNights(checkIn, checkOut)
  if (rateType === 'annual') {
    return roundMoney((annualRate / DAYS_PER_YEAR) * nights)
  }
  if (rateType === 'monthly') {
    return roundMoney((monthlyRate / DAYS_PER_MONTH) * nights)
  }
  if (rateType === 'weekly') {
    return roundMoney((weeklyRate / DAYS_PER_WEEK) * nights)
  }
  return roundMoney(nightlyRate * nights)
}

/** Daily equivalent used for one-night fees (no-show / overstay). */
export function dailyRateForType(
  rateType: RateType,
  nightlyRate: number,
  monthlyRate: number,
  weeklyRate = 0,
  annualRate = 0,
): number {
  if (rateType === 'annual') return roundMoney(annualRate / DAYS_PER_YEAR)
  if (rateType === 'monthly') return roundMoney(monthlyRate / DAYS_PER_MONTH)
  if (rateType === 'weekly') return roundMoney(weeklyRate / DAYS_PER_WEEK)
  return roundMoney(nightlyRate)
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100
}

export function rateTypeLabel(rateType: RateType): string {
  if (rateType === 'annual') return 'Annual (prorated)'
  if (rateType === 'monthly') return 'Monthly (prorated)'
  if (rateType === 'weekly') return 'Weekly (prorated)'
  return 'Nightly'
}
