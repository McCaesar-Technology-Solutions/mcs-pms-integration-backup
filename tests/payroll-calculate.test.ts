import { describe, expect, it } from 'vitest'
import {
  computeCommissionAmount,
  computeNetPay,
  defaultPeriodBounds,
  formatPeriodLabel,
  percentChange,
  roundMoney,
  sumRunTotals,
} from '@/lib/payroll/calculate'
import {
  applySsnitToPayLine,
  computeSsnit,
  deductionsIncludingSsnit,
  otherDeductionsExcludingSsnit,
  SSNIT_EMPLOYEE_RATE,
  SSNIT_EMPLOYER_RATE,
  SSNIT_REMITTANCE_RATE,
} from '@/lib/payroll/ssnit'
import { canAccessPayroll, canManagePayrollRates } from '@/lib/auth/tenant-access'

describe('payroll calculate', () => {
  it('rounds money to 2 decimals', () => {
    expect(roundMoney(10.005)).toBe(10.01)
    expect(roundMoney(10.004)).toBe(10)
  })

  it('computes net pay', () => {
    expect(
      computeNetPay({ basePay: 2000, commission: 450, allowances: 100, deductions: 50 }),
    ).toBe(2500)
  })

  it('computes flat and percent commission', () => {
    expect(computeCommissionAmount('flat', 25, 0)).toBe(25)
    expect(computeCommissionAmount('percent', 10, 200)).toBe(20)
  })

  it('sums run totals excluding excluded lines', () => {
    const totals = sumRunTotals([
      {
        basePay: 100,
        commission: 10,
        allowances: 0,
        deductions: 5,
        netPay: 105,
        status: 'unpaid',
      },
      {
        basePay: 50,
        commission: 0,
        allowances: 0,
        deductions: 0,
        netPay: 50,
        status: 'excluded',
      },
    ])
    expect(totals.employeeCount).toBe(1)
    expect(totals.totalNet).toBe(105)
    expect(totals.totalBase).toBe(100)
    expect(totals.totalSsnitEmployee).toBe(0)
    expect(totals.totalSsnitEmployer).toBe(0)
  })

  it('computes percent change', () => {
    expect(percentChange(110, 100)).toBe(10)
    expect(percentChange(0, 0)).toBe(0)
    expect(percentChange(50, 0)).toBeNull()
  })

  it('builds monthly period bounds', () => {
    const bounds = defaultPeriodBounds('monthly', new Date('2025-03-15T12:00:00'))
    expect(bounds.periodStart).toBe('2025-03-01')
    expect(bounds.periodEnd).toBe('2025-03-31')
  })

  it('formats period labels', () => {
    expect(formatPeriodLabel('2025-03-01', '2025-03-31')).toContain('Mar')
  })
})

describe('SSNIT on basic pay', () => {
  it('uses the statutory 5.5 / 13 / 18.5 split', () => {
    expect(SSNIT_EMPLOYEE_RATE + SSNIT_EMPLOYER_RATE).toBeCloseTo(SSNIT_REMITTANCE_RATE)
  })

  it('splits 18.5% into staff 5.5% and employer 13%', () => {
    const ssnit = computeSsnit(2000)
    expect(ssnit.employee).toBe(110)
    expect(ssnit.employer).toBe(260)
    expect(ssnit.remittance).toBe(370)
  })

  it('does not reduce net by the employer share', () => {
    const basePay = 2000
    const { employee, employer } = computeSsnit(basePay)
    const deductions = deductionsIncludingSsnit(0, employee)
    const net = computeNetPay({ basePay, commission: 0, allowances: 0, deductions })
    expect(net).toBe(1890)
    expect(employer).toBe(260)
    expect(roundMoney(net + employee + employer)).toBe(roundMoney(basePay + employer))
  })

  it('is zero when basic pay is zero', () => {
    expect(computeSsnit(0)).toEqual({ employee: 0, employer: 0, remittance: 0 })
  })

  it('keeps other deductions on top of staff SSNIT', () => {
    const { employee } = computeSsnit(2000)
    expect(deductionsIncludingSsnit(50, employee)).toBe(160)
    expect(otherDeductionsExcludingSsnit(160, employee)).toBe(50)
  })

  it('does not apply SSNIT to commission or allowances', () => {
    const line = applySsnitToPayLine({
      basePay: 2000,
      commission: 400,
      allowances: 100,
      otherDeductions: 0,
    })
    expect(line.ssnitEmployee).toBe(110)
    expect(line.ssnitEmployer).toBe(260)
    expect(line.netPay).toBe(2390)
  })
})

describe('payroll access', () => {
  it('allows owner and manager to access payroll', () => {
    expect(canAccessPayroll('owner')).toBe(true)
    expect(canAccessPayroll('manager')).toBe(true)
    expect(canAccessPayroll('receptionist')).toBe(false)
    expect(canAccessPayroll('technician')).toBe(false)
  })

  it('restricts rate management to owners', () => {
    expect(canManagePayrollRates('owner')).toBe(true)
    expect(canManagePayrollRates('manager')).toBe(false)
  })
})
