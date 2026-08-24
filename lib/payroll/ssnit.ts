import { computeNetPay, roundMoney } from '@/lib/payroll/calculate'
import { computeChargeableIncome, computePaye } from '@/lib/payroll/paye'
import type { PayCycle } from '@/lib/payroll/types'

/** Ghana SSNIT on basic pay (not commission or allowances). */
export const SSNIT_EMPLOYEE_RATE = 0.055
export const SSNIT_EMPLOYER_RATE = 0.13
export const SSNIT_REMITTANCE_RATE = 0.185

export function computeSsnit(basicPay: number): {
  employee: number
  employer: number
  remittance: number
} {
  const base = Math.max(0, roundMoney(basicPay))
  const employee = roundMoney(base * SSNIT_EMPLOYEE_RATE)
  const employer = roundMoney(base * SSNIT_EMPLOYER_RATE)
  return {
    employee,
    employer,
    remittance: roundMoney(employee + employer),
  }
}

export function deductionsIncludingStatutory(
  otherDeductions: number,
  ssnitEmployee: number,
  paye: number,
): number {
  return roundMoney(Math.max(0, otherDeductions) + Math.max(0, ssnitEmployee) + Math.max(0, paye))
}

export function deductionsIncludingSsnit(otherDeductions: number, ssnitEmployee: number): number {
  return deductionsIncludingStatutory(otherDeductions, ssnitEmployee, 0)
}

export function otherDeductionsExcludingStatutory(
  totalDeductions: number,
  ssnitEmployee: number,
  paye: number,
): number {
  return roundMoney(
    Math.max(
      0,
      roundMoney(totalDeductions) - Math.max(0, ssnitEmployee) - Math.max(0, paye),
    ),
  )
}

export function otherDeductionsExcludingSsnit(
  totalDeductions: number,
  ssnitEmployee: number,
  paye = 0,
): number {
  return otherDeductionsExcludingStatutory(totalDeductions, ssnitEmployee, paye)
}

export function applyPayrollLine(input: {
  basePay: number
  commission: number
  allowances: number
  otherDeductions: number
  cycle?: PayCycle
}): {
  basePay: number
  commission: number
  allowances: number
  ssnitEmployee: number
  ssnitEmployer: number
  remittance: number
  chargeableIncome: number
  paye: number
  deductions: number
  netPay: number
} {
  const basePay = roundMoney(Math.max(0, input.basePay))
  const commission = roundMoney(Math.max(0, input.commission))
  const allowances = roundMoney(Math.max(0, input.allowances))
  const otherDeductions = roundMoney(Math.max(0, input.otherDeductions))
  const cycle = input.cycle ?? 'monthly'
  const ssnit = computeSsnit(basePay)
  const gross = roundMoney(basePay + commission + allowances)
  const chargeableIncome = computeChargeableIncome(gross, ssnit.employee)
  const paye = computePaye(chargeableIncome, cycle)
  const deductions = deductionsIncludingStatutory(otherDeductions, ssnit.employee, paye)
  return {
    basePay,
    commission,
    allowances,
    ssnitEmployee: ssnit.employee,
    ssnitEmployer: ssnit.employer,
    remittance: ssnit.remittance,
    chargeableIncome,
    paye,
    deductions,
    netPay: computeNetPay({ basePay, commission, allowances, deductions }),
  }
}

/** @deprecated Use applyPayrollLine — kept for call-site compatibility. */
export function applySsnitToPayLine(
  input: Parameters<typeof applyPayrollLine>[0],
): ReturnType<typeof applyPayrollLine> {
  return applyPayrollLine(input)
}

export function isPayLineStatutoryStale(
  line: {
    status: string
    basePay: number
    commission: number
    allowances: number
    ssnitEmployee: number
    ssnitEmployer: number
    paye: number
  },
  cycle: PayCycle = 'monthly',
): boolean {
  if (line.status === 'excluded') return false
  const expected = applyPayrollLine({
    basePay: line.basePay,
    commission: line.commission,
    allowances: line.allowances,
    otherDeductions: 0,
    cycle,
  })
  return (
    expected.ssnitEmployee !== line.ssnitEmployee ||
    expected.ssnitEmployer !== line.ssnitEmployer ||
    expected.paye !== line.paye
  )
}

export function isPayLineSsnitStale(line: {
  status: string
  basePay: number
  ssnitEmployee: number
  ssnitEmployer: number
  commission?: number
  allowances?: number
  paye?: number
}): boolean {
  return isPayLineStatutoryStale(
    {
      status: line.status,
      basePay: line.basePay,
      commission: line.commission ?? 0,
      allowances: line.allowances ?? 0,
      ssnitEmployee: line.ssnitEmployee,
      ssnitEmployer: line.ssnitEmployer,
      paye: line.paye ?? 0,
    },
    'monthly',
  )
}

/** P&L labour = gross + employer 13% = take-home + SSNIT 5.5% + PAYE + employer 13%. */
export function payrollLabourExpense(
  totalNet: number,
  totalSsnitEmployee: number,
  totalSsnitEmployer: number,
  totalPaye = 0,
): number {
  return roundMoney(
    Math.max(0, totalNet) +
      Math.max(0, totalSsnitEmployee) +
      Math.max(0, totalPaye) +
      Math.max(0, totalSsnitEmployer),
  )
}
