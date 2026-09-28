import type { ExportHotelInfo } from '@/lib/export/types'

export type PayType = 'salary' | 'daily' | 'hourly'
export type CommissionPercentSource = 'fixed' | 'room_nightly'
export type SsnitMode = 'always' | 'when_number' | 'never'
export type PayeMode = 'always' | 'when_tin' | 'never'
export type CommissionTrigger =
  | 'housekeeping_complete'
  | 'manual'
  | 'reservation_created'
  | 'complaint_resolved'

/** UI labels for compensation pay types. */
export const PAY_TYPE_LABELS: Record<PayType, string> = {
  salary: 'Salary (prorated if hired mid-period)',
  daily: 'Daily rate × days worked',
  hourly: 'Hourly rate × attendance hours',
}

export const PAY_TYPE_AMOUNT_HINT =
  'Salary: full period amount (prorated from hire date). Daily: rate per day worked. Hourly: rate per attendance hour (falls back to a period lump if there are no punches).'
export type PayCycle = 'monthly' | 'biweekly' | 'weekly'
export type PayPeriodStatus = 'open' | 'closed'
export type PayRunStatus = 'draft' | 'pending_approval' | 'approved' | 'paid' | 'void'
export type PayLineStatus = 'unpaid' | 'paid' | 'excluded'
export type CommissionRateType = 'flat' | 'percent'
export type CommissionEntryStatus = 'accrued' | 'included' | 'void'
export type PayrollAdvanceStatus = 'open' | 'recovered' | 'void'

export interface EmployeeCompensationRow {
  id: string
  hotelId: string
  /** Null when this person is paid without a software account. */
  profileId: string | null
  payType: PayType
  baseAmount: number
  currency: string
  momoNumber: string | null
  bankName: string | null
  bankAccount: string | null
  tin: string | null
  ssnitNumber: string | null
  hireDate: string | null
  payrollActive: boolean
  notes: string | null
  /** Employee provident rate 0–0.165 of basic (PAYE relief). */
  providentRate: number
  /** Payroll-only identity. Software accounts use the joined profile. */
  phone: string | null
  jobTitle: string | null
  offSystem: boolean
  /** Joined from profiles when loaded with staff */
  staffName?: string
  staffRole?: string
  staffSpecialty?: string | null
  staffEmail?: string | null
  staffActive?: boolean
  profileImagePath?: string | null
}

export interface PayPeriodRow {
  id: string
  hotelId: string
  cycle: PayCycle
  periodStart: string
  periodEnd: string
  status: PayPeriodStatus
}

export interface PayRunRow {
  id: string
  hotelId: string
  payPeriodId: string
  status: PayRunStatus
  totalBase: number
  totalCommission: number
  totalAllowances: number
  totalDeductions: number
  totalNet: number
  totalSsnitEmployee: number
  totalSsnitEmployer: number
  totalPaye: number
  employeeCount: number
  notes: string | null
  approvedAt: string | null
  paidAt: string | null
  expenseId: string | null
  periodStart?: string
  periodEnd?: string
  cycle?: PayCycle
}

export interface PayRunLineRow {
  id: string
  hotelId: string
  payRunId: string
  profileId: string | null
  compensationId: string | null
  basePay: number
  commission: number
  allowances: number
  deductions: number
  ssnitEmployee: number
  ssnitEmployer: number
  paye: number
  /** Provident folded into deductions. Omitted on older payloads; treat as 0. */
  provident?: number
  netPay: number
  status: PayLineStatus
  overrideReason: string | null
  notes: string | null
  staffName: string
  staffRole: string
  staffSpecialty: string | null
  profileImagePath: string | null
  momoNumber?: string | null
  bankName?: string | null
  bankAccount?: string | null
  tin?: string | null
  ssnitNumber?: string | null
}

export interface CommissionRuleRow {
  id: string
  hotelId: string
  name: string
  trigger: CommissionTrigger
  rateType: CommissionRateType
  rateValue: number
  percentBaseAmount: number
  percentSource: CommissionPercentSource
  taskType: 'clean' | 'inspect' | 'maintenance' | 'restock' | null
  roleFilter: 'manager' | 'technician' | 'receptionist' | null
  active: boolean
}

export interface CommissionEntryRow {
  id: string
  hotelId: string
  profileId: string
  ruleId: string | null
  sourceType: 'housekeeping_task' | 'manual' | 'reservation' | 'complaint'
  sourceId: string | null
  description: string
  amount: number
  accruedOn: string
  payPeriodId: string | null
  payRunLineId: string | null
  status: CommissionEntryStatus
}

export interface PayrollSettingsRow {
  id: string
  hotelId: string
  defaultCycle: PayCycle
  postExpenseOnPaid: boolean
  ssnitEmployeeRate: number
  ssnitEmployerRate: number
  ssnitMode: SsnitMode
  payeMode: PayeMode
  ssnitMaxInsurable: number
  ssnitMinInsurable: number
  requireSubmitBeforeApprove: boolean
}

export interface PayrollAdvanceRow {
  id: string
  hotelId: string
  profileId: string | null
  compensationId: string | null
  amount: number
  description: string
  issuedOn: string
  status: PayrollAdvanceStatus
  workerName?: string
}

export interface PayrollHistoryPoint {
  label: string
  periodStart: string
  periodEnd: string
  net: number
  commission: number
  runId: string | null
  status: PayRunStatus | null
}

export interface PayrollOverviewData {
  hotelName: string
  hotel: ExportHotelInfo
  settings: PayrollSettingsRow
  compensation: EmployeeCompensationRow[]
  activeStaffCount: number
  payrollActiveCount: number
  periods: PayPeriodRow[]
  currentPeriod: PayPeriodRow | null
  currentRun: PayRunRow | null
  lines: PayRunLineRow[]
  history: PayrollHistoryPoint[]
  commissionRules: CommissionRuleRow[]
  openAdvances: PayrollAdvanceRow[]
  previousRun: PayRunRow | null
  unpaidNet: number
  exceptionsCount: number
}
