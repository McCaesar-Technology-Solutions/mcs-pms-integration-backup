import { describe, expect, it } from 'vitest'
import { sumPairedAttendanceHours } from '@/lib/payroll/attendance-hours'
import {
  dateRangesOverlap,
  maskLast4,
  resolvePeriodBasePay,
} from '@/lib/payroll/period-base'
import {
  applyPayrollLine,
  shouldApplyPaye,
  shouldApplySsnit,
} from '@/lib/payroll/ssnit'

describe('resolvePeriodBasePay', () => {
  it('prorates salary from hire date mid-period', () => {
    const result = resolvePeriodBasePay({
      payType: 'salary',
      baseAmount: 3000,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      hireDate: '2026-09-16',
    })
    expect(result.periodDays).toBe(30)
    expect(result.daysWorked).toBe(15)
    expect(result.basePay).toBe(1500)
  })

  it('multiplies daily rate by days worked', () => {
    const result = resolvePeriodBasePay({
      payType: 'daily',
      baseAmount: 100,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-10',
      hireDate: '2026-09-06',
    })
    expect(result.daysWorked).toBe(5)
    expect(result.basePay).toBe(500)
  })

  it('uses attendance hours for hourly when punches exist', () => {
    const result = resolvePeriodBasePay({
      payType: 'hourly',
      baseAmount: 20,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-07',
      attendanceHours: 12.5,
    })
    expect(result.hoursUsed).toBe(12.5)
    expect(result.basePay).toBe(250)
  })

  it('falls back to period lump for hourly with no punches', () => {
    const result = resolvePeriodBasePay({
      payType: 'hourly',
      baseAmount: 800,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      attendanceHours: 0,
    })
    expect(result.hoursUsed).toBe(0)
    expect(result.basePay).toBe(800)
  })

  it('returns zero when hire date is after period end', () => {
    const result = resolvePeriodBasePay({
      payType: 'salary',
      baseAmount: 2000,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
      hireDate: '2026-10-01',
    })
    expect(result.basePay).toBe(0)
    expect(result.daysWorked).toBe(0)
  })
})

describe('dateRangesOverlap', () => {
  it('detects inclusive overlap and adjacent non-overlap', () => {
    expect(dateRangesOverlap('2026-09-01', '2026-09-15', '2026-09-15', '2026-09-30')).toBe(true)
    expect(dateRangesOverlap('2026-09-01', '2026-09-14', '2026-09-15', '2026-09-30')).toBe(false)
    expect(dateRangesOverlap('2026-09-01', '2026-09-30', '2026-08-01', '2026-08-31')).toBe(false)
  })
})

describe('maskLast4', () => {
  it('masks long values and keeps short ones', () => {
    expect(maskLast4('0244123456')).toBe('••••3456')
    expect(maskLast4('1234')).toBe('1234')
    expect(maskLast4('')).toBe(null)
    expect(maskLast4(null)).toBe(null)
  })
})

describe('sumPairedAttendanceHours', () => {
  it('pairs clock_in to next clock_out', () => {
    const hours = sumPairedAttendanceHours([
      { event_type: 'clock_in', occurred_at: '2026-09-01T08:00:00.000Z' },
      { event_type: 'clock_out', occurred_at: '2026-09-01T12:00:00.000Z' },
      { event_type: 'clock_in', occurred_at: '2026-09-01T13:00:00.000Z' },
      { event_type: 'clock_out', occurred_at: '2026-09-01T17:30:00.000Z' },
    ])
    expect(hours).toBe(8.5)
  })

  it('ignores unpaired punches', () => {
    expect(
      sumPairedAttendanceHours([
        { event_type: 'clock_in', occurred_at: '2026-09-01T08:00:00.000Z' },
      ]),
    ).toBe(0)
  })
})

describe('statutory gating and rates', () => {
  it('gates SSNIT and PAYE by mode', () => {
    expect(shouldApplySsnit('always', null)).toBe(true)
    expect(shouldApplySsnit('when_number', null)).toBe(false)
    expect(shouldApplySsnit('when_number', 'SN123')).toBe(true)
    expect(shouldApplySsnit('never', 'SN123')).toBe(false)
    expect(shouldApplyPaye('when_tin', null)).toBe(false)
    expect(shouldApplyPaye('when_tin', 'C000')).toBe(true)
  })

  it('applies custom SSNIT rates and can skip statutory', () => {
    const withRates = applyPayrollLine({
      basePay: 1000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
      ssnitEmployeeRate: 0.05,
      ssnitEmployerRate: 0.1,
      applyPaye: false,
    })
    expect(withRates.ssnitEmployee).toBe(50)
    expect(withRates.ssnitEmployer).toBe(100)
    expect(withRates.paye).toBe(0)

    const skipped = applyPayrollLine({
      basePay: 1000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
      applySsnit: false,
      applyPaye: false,
    })
    expect(skipped.ssnitEmployee).toBe(0)
    expect(skipped.deductions).toBe(0)
    expect(skipped.netPay).toBe(1000)
  })
})
