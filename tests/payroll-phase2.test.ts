import { describe, expect, it } from 'vitest'
import {
  buildPayeWithholdingCsv,
  buildSsnitRemittanceCsv,
} from '@/lib/payroll/exports'
import {
  computeProvidentContribution,
  computeSsnit,
  applyPayrollLine,
  insurableBasicPay,
  SSNIT_MAX_INSURABLE_MONTHLY,
} from '@/lib/payroll/ssnit'
import type { PayRunLineRow, PayRunRow } from '@/lib/payroll/types'

describe('SSNIT insurable ceiling', () => {
  it('caps basic at monthly max', () => {
    expect(insurableBasicPay(100000, 'monthly')).toBe(SSNIT_MAX_INSURABLE_MONTHLY)
    const ssnit = computeSsnit(100000, { employeeRate: 0.055, employerRate: 0.13 })
    expect(ssnit.insurableBasic).toBe(69000)
    expect(ssnit.employee).toBe(3795)
    expect(ssnit.employer).toBe(8970)
  })

  it('floors low basic at monthly min when applying SSNIT', () => {
    expect(insurableBasicPay(100, 'monthly')).toBe(587.8)
  })

  it('returns 0 for zero basic', () => {
    expect(insurableBasicPay(0, 'monthly')).toBe(0)
  })
})

describe('provident PAYE relief', () => {
  it('caps provident at 16.5% of basic', () => {
    expect(computeProvidentContribution(1000, 0.2)).toBe(165)
    expect(computeProvidentContribution(1000, 0.1)).toBe(100)
  })

  it('reduces chargeable income and net', () => {
    const without = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
      providentRate: 0,
      applyPaye: true,
    })
    const withPf = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
      providentRate: 0.1,
      applyPaye: true,
    })
    expect(withPf.provident).toBe(200)
    expect(withPf.chargeableIncome).toBeLessThan(without.chargeableIncome)
    expect(withPf.netPay).toBeLessThan(without.netPay)
  })
})

describe('remittance CSV builders', () => {
  const run: PayRunRow = {
    id: 'r1',
    hotelId: 'h1',
    payPeriodId: 'p1',
    status: 'paid',
    totalBase: 2000,
    totalCommission: 0,
    totalAllowances: 0,
    totalDeductions: 200,
    totalNet: 1800,
    totalSsnitEmployee: 110,
    totalSsnitEmployer: 260,
    totalPaye: 50,
    employeeCount: 1,
    notes: null,
    approvedAt: null,
    paidAt: null,
    expenseId: null,
    periodStart: '2026-09-01',
    periodEnd: '2026-09-30',
  }

  const lines: PayRunLineRow[] = [
    {
      id: 'l1',
      hotelId: 'h1',
      payRunId: 'r1',
      profileId: 'u1',
      compensationId: null,
      basePay: 2000,
      commission: 0,
      allowances: 0,
      deductions: 200,
      ssnitEmployee: 110,
      ssnitEmployer: 260,
      paye: 50,
      netPay: 1800,
      status: 'paid',
      overrideReason: null,
      notes: null,
      staffName: 'Ama',
      staffRole: 'technician',
      staffSpecialty: null,
      profileImagePath: null,
      tin: 'C123',
      ssnitNumber: 'SN1',
    },
  ]

  it('builds PAYE and SSNIT CSVs with staff rows', () => {
    const paye = buildPayeWithholdingCsv({ hotelName: 'MoJo', run, lines })
    expect(paye.some((row) => row.includes('PAYE withholding'))).toBe(true)
    expect(paye.some((row) => row[0] === 'Ama')).toBe(true)

    const ssnit = buildSsnitRemittanceCsv({ hotelName: 'MoJo', run, lines })
    expect(ssnit.some((row) => row.includes('SSNIT remittance'))).toBe(true)
    expect(ssnit.some((row) => row[0] === 'Ama' && row.includes('SN1'))).toBe(true)
  })
})
