import { describe, expect, it } from 'vitest'
import {
  DAYS_PER_YEAR,
  calculateStayTotal,
  dailyRateForType,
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

  it('prorates an explicit annual rate over a fixed 365-day year', () => {
    expect(DAYS_PER_YEAR).toBe(365)
    expect(calculateStayTotal('annual', '2026-01-01', '2027-01-01', 100, 3000, 700, 36500)).toBe(36500)
    expect(calculateStayTotal('annual', '2026-06-01', '2026-06-04', 100, 3000, 700, 36500)).toBe(300)
  })

  it('does not switch a long stay to annual unless that rate type is passed', () => {
    expect(calculateStayTotal('nightly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
    expect(calculateStayTotal('monthly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
    expect(calculateStayTotal('weekly', '2026-01-01', '2027-01-01', 100, 3000, 700, 73000)).toBe(36500)
  })

  it('keeps the 365 divisor on a leap-year span', () => {
    expect(calculateStayTotal('annual', '2024-01-01', '2025-01-01', 0, 0, 0, 36500)).toBe(36600)
    expect(calculateStayTotal('nightly', '2024-01-01', '2025-01-01', 100, 0, 0, 36500)).toBe(36600)
  })

  it('returns zero when an annual rate is missing', () => {
    expect(calculateStayTotal('annual', '2026-06-01', '2026-06-04', 100, 3000, 700, 0)).toBe(0)
  })
})

describe('dailyRateForType', () => {
  it('returns the correct daily equivalent', () => {
    expect(dailyRateForType('nightly', 100, 0, 0)).toBe(100)
    expect(dailyRateForType('weekly', 0, 0, 700)).toBe(100)
    expect(dailyRateForType('monthly', 0, 3000, 0)).toBe(100)
    expect(dailyRateForType('annual', 0, 0, 0, 36500)).toBe(100)
  })
})

describe('rateTypeLabel', () => {
  it('labels each rate type', () => {
    expect(rateTypeLabel('nightly')).toBe('Nightly')
    expect(rateTypeLabel('weekly')).toBe('Weekly (prorated)')
    expect(rateTypeLabel('monthly')).toBe('Monthly (prorated)')
    expect(rateTypeLabel('annual')).toBe('Annual (prorated)')
  })
})
