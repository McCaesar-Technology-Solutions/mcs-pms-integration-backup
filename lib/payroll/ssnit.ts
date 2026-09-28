import { computeNetPay, roundMoney } from '@/lib/payroll/calculate'
import { computeChargeableIncome, computePaye } from '@/lib/payroll/paye'
import type { PayCycle } from '@/lib/payroll/types'

/** Ghana SSNIT on basic pay (not commission or allowances). */
export const SSNIT_EMPLOYEE_RATE = 0.055
export const SSNIT_EMPLOYER_RATE = 0.13
export const SSNIT_REMITTANCE_RATE = 0.185

/** 2026 SSNIT monthly insurable earnings (hotel-overridable). */
export const SSNIT_MAX_INSURABLE_MONTHLY = 69000
export const SSNIT_MIN_INSURABLE_MONTHLY = 587.8

/** Max employee provident / Tier-3 style rate of basic for PAYE relief. */
export const PROVIDENT_RATE_MAX = 0.165

/** Scale monthly SSNIT ceilings to the pay cycle. */
export function scaleInsurableCeiling(monthlyAmount: number, cycle: PayCycle): number {
  const amount = Math.max(0, roundMoney(monthlyAmount))
  if (cycle === 'weekly') return roundMoney(amount * (12 / 52))
  if (cycle === 'biweekly') return roundMoney(amount * (12 / 26))
  return amount
}

/**
 * Cap (and optionally floor) basic pay for SSNIT contribution base.
 * When basic is 0, returns 0 (do not force the minimum onto unpaid staff).
 */
export function insurableBasicPay(
  basicPay: number,
  cycle: PayCycle = 'monthly',
  limits?: { maxMonthly?: number; minMonthly?: number },
): number {
  const basic = Math.max(0, roundMoney(basicPay))
  if (basic === 0) return 0
  const max = scaleInsurableCeiling(limits?.maxMonthly ?? SSNIT_MAX_INSURABLE_MONTHLY, cycle)
  const min = scaleInsurableCeiling(limits?.minMonthly ?? SSNIT_MIN_INSURABLE_MONTHLY, cycle)
  return roundMoney(Math.min(max, Math.max(min, basic)))
}

export function computeSsnit(
  basicPay: number,
  rates?: {
    employeeRate?: number
    employerRate?: number
    cycle?: PayCycle
    maxInsurableMonthly?: number
    minInsurableMonthly?: number
  },
): {
  employee: number
  employer: number
  remittance: number
  insurableBasic: number
} {
  const employeeRate = rates?.employeeRate ?? SSNIT_EMPLOYEE_RATE
  const employerRate = rates?.employerRate ?? SSNIT_EMPLOYER_RATE
  const cycle = rates?.cycle ?? 'monthly'
  const insurable = insurableBasicPay(basicPay, cycle, {
    maxMonthly: rates?.maxInsurableMonthly,
    minMonthly: rates?.minInsurableMonthly,
  })
  const employee = roundMoney(insurable * employeeRate)
  const employer = roundMoney(insurable * employerRate)
  return {
    employee,
    employer,
    remittance: roundMoney(employee + employer),
    insurableBasic: insurable,
  }
}

export function deductionsIncludingStatutory(
  otherDeductions: number,
  ssnitEmployee: number,
  paye: number,
  provident = 0,
): number {
  return roundMoney(
    Math.max(0, otherDeductions) +
      Math.max(0, ssnitEmployee) +
      Math.max(0, paye) +
      Math.max(0, provident),
  )
}

export function deductionsIncludingSsnit(otherDeductions: number, ssnitEmployee: number): number {
  return deductionsIncludingStatutory(otherDeductions, ssnitEmployee, 0, 0)
}

export function otherDeductionsExcludingStatutory(
  totalDeductions: number,
  ssnitEmployee: number,
  paye: number,
  provident = 0,
): number {
  return roundMoney(
    Math.max(
      0,
      roundMoney(totalDeductions) -
        Math.max(0, ssnitEmployee) -
        Math.max(0, paye) -
        Math.max(0, provident),
    ),
  )
}

export function otherDeductionsExcludingSsnit(
  totalDeductions: number,
  ssnitEmployee: number,
  paye = 0,
): number {
  return otherDeductionsExcludingStatutory(totalDeductions, ssnitEmployee, paye, 0)
}

export type StatutoryMode = 'always' | 'when_number' | 'when_tin' | 'never'

export function computeProvidentContribution(
  basicPay: number,
  providentRate: number | null | undefined,
): number {
  const rate = Math.min(PROVIDENT_RATE_MAX, Math.max(0, Number(providentRate ?? 0)))
  if (rate === 0) return 0
  return roundMoney(Math.max(0, roundMoney(basicPay)) * rate)
}

export function applyPayrollLine(input: {
  basePay: number
  commission: number
  allowances: number
  otherDeductions: number
  cycle?: PayCycle
  applySsnit?: boolean
  applyPaye?: boolean
  ssnitEmployeeRate?: number
  ssnitEmployerRate?: number
  ssnitMaxInsurableMonthly?: number
  ssnitMinInsurableMonthly?: number
  providentRate?: number | null
}): {
  basePay: number
  commission: number
  allowances: number
  ssnitEmployee: number
  ssnitEmployer: number
  remittance: number
  insurableBasic: number
  provident: number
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
  const applySsnit = input.applySsnit !== false
  const applyPaye = input.applyPaye !== false
  const ssnit = applySsnit
    ? computeSsnit(basePay, {
        employeeRate: input.ssnitEmployeeRate,
        employerRate: input.ssnitEmployerRate,
        cycle,
        maxInsurableMonthly: input.ssnitMaxInsurableMonthly,
        minInsurableMonthly: input.ssnitMinInsurableMonthly,
      })
    : { employee: 0, employer: 0, remittance: 0, insurableBasic: 0 }
  const provident = computeProvidentContribution(basePay, input.providentRate)
  const gross = roundMoney(basePay + commission + allowances)
  const chargeableIncome = computeChargeableIncome(gross, ssnit.employee, provident)
  const paye = applyPaye ? computePaye(chargeableIncome, cycle) : 0
  const deductions = deductionsIncludingStatutory(
    otherDeductions,
    ssnit.employee,
    paye,
    provident,
  )
  return {
    basePay,
    commission,
    allowances,
    ssnitEmployee: ssnit.employee,
    ssnitEmployer: ssnit.employer,
    remittance: ssnit.remittance,
    insurableBasic: ssnit.insurableBasic,
    provident,
    chargeableIncome,
    paye,
    deductions,
    netPay: computeNetPay({ basePay, commission, allowances, deductions }),
  }
}

export function shouldApplySsnit(
  mode: 'always' | 'when_number' | 'never',
  ssnitNumber: string | null | undefined,
): boolean {
  if (mode === 'never') return false
  if (mode === 'always') return true
  return Boolean(ssnitNumber?.trim())
}

export function shouldApplyPaye(
  mode: 'always' | 'when_tin' | 'never',
  tin: string | null | undefined,
): boolean {
  if (mode === 'never') return false
  if (mode === 'always') return true
  return Boolean(tin?.trim())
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

/** P&L labour = gross + employer 13% = take-home + all staff deductions + employer SSNIT. */
export function payrollLabourExpense(
  totalNet: number,
  totalDeductions: number,
  totalSsnitEmployer: number,
): number {
  return roundMoney(
    Math.max(0, totalNet) + Math.max(0, totalDeductions) + Math.max(0, totalSsnitEmployer),
  )
}
