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
  applyPayrollLine,
  computeSsnit,
  deductionsIncludingSsnit,
  isPayLineStatutoryStale,
  otherDeductionsExcludingSsnit,
  payrollLabourExpense,
  SSNIT_EMPLOYEE_RATE,
  SSNIT_EMPLOYER_RATE,
  SSNIT_REMITTANCE_RATE,
} from '@/lib/payroll/ssnit'
import { computeChargeableIncome, computePaye } from '@/lib/payroll/paye'
import { buildPayRunCsv } from '@/lib/payroll/exports'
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
    expect(computeSsnit(0)).toEqual({
      employee: 0,
      employer: 0,
      remittance: 0,
      insurableBasic: 0,
    })
  })

  it('keeps other deductions on top of staff SSNIT', () => {
    const { employee } = computeSsnit(2000)
    expect(deductionsIncludingSsnit(50, employee)).toBe(160)
    expect(otherDeductionsExcludingSsnit(160, employee)).toBe(50)
  })

  it('does not apply SSNIT to commission or allowances', () => {
    const line = applyPayrollLine({
      basePay: 2000,
      commission: 400,
      allowances: 100,
      otherDeductions: 0,
    })
    expect(line.ssnitEmployee).toBe(110)
    expect(line.ssnitEmployer).toBe(260)
    expect(line.chargeableIncome).toBe(2390)
    expect(line.paye).toBe(309)
    expect(line.netPay).toBe(2081)
  })

  it('flags draft lines that still have no SSNIT or PAYE', () => {
    expect(
      isPayLineStatutoryStale({
        status: 'unpaid',
        basePay: 2000,
        commission: 0,
        allowances: 0,
        ssnitEmployee: 110,
        ssnitEmployer: 260,
        paye: 0,
      }),
    ).toBe(true)
    const expected = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
    })
    expect(
      isPayLineStatutoryStale({
        status: 'unpaid',
        basePay: 2000,
        commission: 0,
        allowances: 0,
        ssnitEmployee: expected.ssnitEmployee,
        ssnitEmployer: expected.ssnitEmployer,
        paye: expected.paye,
      }),
    ).toBe(false)
  })

  it('posts labour expense as gross plus employer 13%', () => {
    const line = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
    })
    const expense = payrollLabourExpense(line.netPay, line.deductions, line.ssnitEmployer)
    expect(expense).toBe(2260)
    expect(expense).toBe(roundMoney(2000 + line.ssnitEmployer))
    expect(expense).toBe(roundMoney(line.netPay + line.deductions + line.ssnitEmployer))
  })

  it('does not drop other deductions from labour expense', () => {
    const line = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 50,
    })
    expect(payrollLabourExpense(line.netPay, line.deductions, line.ssnitEmployer)).toBe(2260)
  })
})

describe('PAYE 2026 GRA monthly bands', () => {
  it('is zero on the tax-free slice', () => {
    expect(computePaye(0)).toBe(0)
    expect(computePaye(490)).toBe(0)
  })

  it('taxes the 5% and 10% slices', () => {
    expect(computePaye(600)).toBe(5.5)
    expect(computePaye(730)).toBe(18.5)
  })

  it('uses chargeable income after staff SSNIT, not gross', () => {
    const ssnit = computeSsnit(2000)
    const chargeable = computeChargeableIncome(2000, ssnit.employee)
    expect(chargeable).toBe(1890)
    expect(computePaye(chargeable)).toBe(221.5)
  })

  it('does not treat other deductions as PAYE relief', () => {
    const withOther = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 50,
    })
    const without = applyPayrollLine({
      basePay: 2000,
      commission: 0,
      allowances: 0,
      otherDeductions: 0,
    })
    expect(withOther.paye).toBe(without.paye)
    expect(withOther.netPay).toBe(roundMoney(without.netPay - 50))
  })

  it('scales weekly PAYE from the monthly GRA result', () => {
    const scale = 12 / 52
    const weeklyPay = 436.15
    const monthlyEquivalent = roundMoney(weeklyPay / scale)
    expect(computePaye(weeklyPay, 'weekly')).toBe(
      roundMoney(computePaye(monthlyEquivalent, 'monthly') * scale),
    )
  })

  it('taxes income above the 30% slice at 35%', () => {
    const atCap = computePaye(50416.67)
    expect(computePaye(50417.67)).toBe(roundMoney(atCap + 0.35))
  })
})

describe('payroll CSV', () => {
  it('is a flat table and does not double-count statutory deductions', () => {
    const csv = buildPayRunCsv({
      hotelName: 'Test Hotel',
      run: {
        id: 'r1',
        hotelId: 'h1',
        payPeriodId: 'p1',
        status: 'draft',
        totalBase: 2000,
        totalCommission: 0,
        totalAllowances: 0,
        totalDeductions: 210,
        totalNet: 1790,
        totalSsnitEmployee: 110,
        totalSsnitEmployer: 260,
        totalPaye: 50,
        employeeCount: 1,
        notes: null,
        approvedAt: null,
        paidAt: null,
        expenseId: null,
      },
      lines: [
        {
          id: 'l1',
          hotelId: 'h1',
          payRunId: 'r1',
          profileId: 's1',
          compensationId: null,
          basePay: 2000,
          commission: 0,
          allowances: 0,
          deductions: 210,
          ssnitEmployee: 110,
          ssnitEmployer: 260,
          paye: 50,
          provident: 20,
          netPay: 1790,
          status: 'unpaid',
          overrideReason: null,
          notes: null,
          staffName: 'Ama',
          staffRole: 'technician',
          staffSpecialty: null,
          profileImagePath: null,
        },
      ],
    })
    expect(csv[0]).toEqual([
      'Hotel',
      'Period',
      'Staff',
      'Role',
      'Base pay',
      'Commission',
      'Allowances',
      'Other deductions',
      'SSNIT staff',
      'SSNIT employer',
      'SSNIT remittance',
      'Provident',
      'PAYE',
      'Net pay',
      'Status',
      'TIN',
      'SSNIT number',
      'MoMo',
      'Bank name',
      'Bank account',
    ])
    const row = csv[1]
    expect(row[0]).toBe('Test Hotel')
    expect(row[2]).toBe('Ama')
    expect(row[14]).toBe('Unpaid')
    const other = Number(row[7])
    const ssnitStaff = Number(row[8])
    const remittance = Number(row[10])
    const provident = Number(row[11])
    const paye = Number(row[12])
    expect(other + ssnitStaff + provident + paye).toBe(210)
    expect(remittance).toBe(370)
    expect(csv.some((line) => line[0] === 'Total net')).toBe(false)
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
