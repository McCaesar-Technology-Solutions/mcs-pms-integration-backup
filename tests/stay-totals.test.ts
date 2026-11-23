import { describe, expect, it } from 'vitest'
import {
  AnnualBillingPeriodError,
  annualBillingPeriodEnd,
  calculateStayTotal,
  dailyRateForType,
  previewStayTotal,
  rateTypeLabel,
} from '@/lib/pricing/stay-totals'

describe('calculateStayTotal', () => {
  it('multiplies nightly rate by nights', () => {
    expect(calculateStayTotal('nightly', '2026-06-01', '2026-06-04', 100, 0)).toBe(300)
  })

  it('prorates weekly rate over 7-day weeks', () => {
    expect(calculateStayTotal('weekly', '2026-06-01', '2026-06-08', 0, 0, 700)).toBe(700)
    expect(calculateStayTotal('weekly', '2026-06-01', '2026-06-04', 0, 0, 700)).toBe(300)
  })

  it('prorates monthly rate over 30-day months', () => {
    expect(calculateStayTotal('monthly', '2026-06-01', '2026-06-31', 0, 3000)).toBe(3000)
    expect(calculateStayTotal('monthly', '2026-06-01', '2026-06-04', 0, 3000)).toBe(300)
  })

  it('charges the manager-set annual amount for one billing period and ignores other rates', () => {
    expect(annualBillingPeriodEnd('2026-01-01')).toBe('2027-01-01')
    expect(calculateStayTotal('annual', '2026-01-01', '2027-01-01', 100, 3000, 700, 36500)).toBe(36500)
    expect(calculateStayTotal('annual', '2026-03-15', '2027-03-15', 999, 1, 1, 12000.5)).toBe(12000.5)
  })

  it('refuses to treat a short stay as a full annual period or to prorate it', () => {
    expect(() =>
      calculateStayTotal('annual', '2026-06-01', '2026-06-04', 100, 3000, 700, 36500),
    ).toThrow(AnnualBillingPeriodError)
    expect(previewStayTotal('annual', '2026-06-01', '2026-06-04', 100, 3000, 700, 36500)).toBeNull()
  })

  it('does not switch a long stay to annual unless that rate type is passed', () => {
    expect(calculateStayTotal('nightly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
    expect(calculateStayTotal('monthly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
    expect(calculateStayTotal('weekly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
  })

  it('keeps the configured annual amount across a leap year and clamps 29 February', () => {
    expect(calculateStayTotal('annual', '2024-01-01', '2025-01-01', 0, 0, 0, 36500)).toBe(36500)
    expect(calculateStayTotal('nightly', '2024-01-01', '2025-01-01', 100, 0, 0, 36500)).toBe(36600)
    expect(annualBillingPeriodEnd('2024-02-29')).toBe('2025-02-28')
    expect(calculateStayTotal('annual', '2024-02-29', '2025-02-28', 0, 0, 0, 40000)).toBe(40000)
    expect(() => calculateStayTotal('annual', '2024-02-29', '2025-03-01', 0, 0, 0, 40000)).toThrow(
      AnnualBillingPeriodError,
    )
  })

  it('requires a positive annual amount even when the dates are one year', () => {
    expect(() => calculateStayTotal('annual', '2026-01-01', '2027-01-01', 100, 3000, 700, 0)).toThrow(
      AnnualBillingPeriodError,
    )
  })
})

describe('dailyRateForType', () => {
  it('returns the correct daily equivalent', () => {
    expect(dailyRateForType('nightly', 100, 0, 0)).toBe(100)
    expect(dailyRateForType('weekly', 0, 0, 700)).toBe(100)
    expect(dailyRateForType('monthly', 0, 3000, 0)).toBe(100)
    expect(() => dailyRateForType('annual', 0, 0, 0, 36500)).toThrow(AnnualBillingPeriodError)
  })
})

describe('rateTypeLabel', () => {
  it('labels each rate type', () => {
    expect(rateTypeLabel('nightly')).toBe('Nightly')
    expect(rateTypeLabel('weekly')).toBe('Weekly (prorated)')
    expect(rateTypeLabel('monthly')).toBe('Monthly (prorated)')
    expect(rateTypeLabel('annual')).toBe('Annual')
  })
})
