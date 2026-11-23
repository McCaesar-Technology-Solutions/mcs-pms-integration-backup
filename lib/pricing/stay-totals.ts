import { stayNights } from '@/lib/stays/helpers'

export type RateType = 'nightly' | 'weekly' | 'monthly' | 'annual'

const DAYS_PER_WEEK = 7
const DAYS_PER_MONTH = 30

export const ANNUAL_PERIOD_MESSAGE =
  'Annual pricing charges the manager-set annual amount for one billing period: arrival through the same calendar date next year. A shorter or longer stay is not prorated. Choose Nightly, Weekly, or Monthly, or set the dates to one full year.'

export const ANNUAL_ONE_NIGHT_FEE_MESSAGE =
  'A one-night no-show, overstay, or cancellation penalty is not derived from the annual amount. An authorized price is required.'

export class AnnualBillingPeriodError extends Error {
  constructor(message = ANNUAL_PERIOD_MESSAGE) {
    super(message)
    this.name = 'AnnualBillingPeriodError'
  }
}

/** Anniversary one year after arrival. 29 February lands on 28 February in a non-leap year. */
export function annualBillingPeriodEnd(checkIn: string): string {
  const [year, month, day] = checkIn.split('-').map(Number)
  const next = new Date(Date.UTC(year + 1, month - 1, day))
  if (next.getUTCMonth() !== month - 1) {
    return `${year + 1}-02-28`
  }
  const monthText = String(next.getUTCMonth() + 1).padStart(2, '0')
  const dayText = String(next.getUTCDate()).padStart(2, '0')
  return `${next.getUTCFullYear()}-${monthText}-${dayText}`
}

export function isAnnualBillingPeriod(checkIn: string, checkOut: string): boolean {
  return checkOut === annualBillingPeriodEnd(checkIn)
}

/** Stay total. Weekly and monthly still prorate. Annual is the configured amount for one year. */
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
    if (!(annualRate > 0) || !isAnnualBillingPeriod(checkIn, checkOut)) {
      throw new AnnualBillingPeriodError()
    }
    return roundMoney(annualRate)
  }
  if (rateType === 'monthly') {
    return roundMoney((monthlyRate / DAYS_PER_MONTH) * nights)
  }
  if (rateType === 'weekly') {
    return roundMoney((weeklyRate / DAYS_PER_WEEK) * nights)
  }
  return roundMoney(nightlyRate * nights)
}

export function previewStayTotal(
  rateType: RateType,
  checkIn: string,
  checkOut: string,
  nightlyRate: number,
  monthlyRate: number,
  weeklyRate = 0,
  annualRate = 0,
): number | null {
  try {
    return calculateStayTotal(
      rateType,
      checkIn,
      checkOut,
      nightlyRate,
      monthlyRate,
      weeklyRate,
      annualRate,
    )
  } catch (error) {
    if (error instanceof AnnualBillingPeriodError) return null
    throw error
  }
}

/** Daily equivalent used for one-night fees (no-show / overstay). Annual has no daily equivalent. */
export function dailyRateForType(
  rateType: RateType,
  nightlyRate: number,
  monthlyRate: number,
  weeklyRate = 0,
  annualRate = 0,
): number {
  if (rateType === 'annual') {
    throw new AnnualBillingPeriodError(ANNUAL_ONE_NIGHT_FEE_MESSAGE)
  }
  void annualRate
  if (rateType === 'monthly') return roundMoney(monthlyRate / DAYS_PER_MONTH)
  if (rateType === 'weekly') return roundMoney(weeklyRate / DAYS_PER_WEEK)
  return roundMoney(nightlyRate)
}

export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100
}

export function rateTypeLabel(rateType: RateType): string {
  if (rateType === 'annual') return 'Annual'
  if (rateType === 'monthly') return 'Monthly (prorated)'
  if (rateType === 'weekly') return 'Weekly (prorated)'
  return 'Nightly'
}
