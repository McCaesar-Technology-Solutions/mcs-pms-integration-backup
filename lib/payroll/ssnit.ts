import { computeNetPay, roundMoney } from '@/lib/payroll/calculate'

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

export function deductionsIncludingSsnit(otherDeductions: number, ssnitEmployee: number): number {
  return roundMoney(Math.max(0, otherDeductions) + Math.max(0, ssnitEmployee))
}

export function otherDeductionsExcludingSsnit(
  totalDeductions: number,
  ssnitEmployee: number,
): number {
  return roundMoney(Math.max(0, roundMoney(totalDeductions) - Math.max(0, ssnitEmployee)))
}

export function applySsnitToPayLine(input: {
  basePay: number
  commission: number
  allowances: number
  otherDeductions: number
}): {
  basePay: number
  commission: number
  allowances: number
  ssnitEmployee: number
  ssnitEmployer: number
  remittance: number
  deductions: number
  netPay: number
} {
  const basePay = roundMoney(Math.max(0, input.basePay))
  const commission = roundMoney(Math.max(0, input.commission))
  const allowances = roundMoney(Math.max(0, input.allowances))
  const otherDeductions = roundMoney(Math.max(0, input.otherDeductions))
  const ssnit = computeSsnit(basePay)
  const deductions = deductionsIncludingSsnit(otherDeductions, ssnit.employee)
  return {
    basePay,
    commission,
    allowances,
    ssnitEmployee: ssnit.employee,
    ssnitEmployer: ssnit.employer,
    remittance: ssnit.remittance,
    deductions,
    netPay: computeNetPay({ basePay, commission, allowances, deductions }),
  }
}

export function isPayLineSsnitStale(line: {
  status: string
  basePay: number
  ssnitEmployee: number
  ssnitEmployer: number
}): boolean {
  if (line.status === 'excluded') return false
  const expected = computeSsnit(line.basePay)
  return expected.employee !== line.ssnitEmployee || expected.employer !== line.ssnitEmployer
}

/** P&L labour = gross + employer 13% = take-home + staff 5.5% withheld + employer 13%. */
export function payrollLabourExpense(
  totalNet: number,
  totalSsnitEmployee: number,
  totalSsnitEmployer: number,
): number {
  return roundMoney(
    Math.max(0, totalNet) + Math.max(0, totalSsnitEmployee) + Math.max(0, totalSsnitEmployer),
  )
}
