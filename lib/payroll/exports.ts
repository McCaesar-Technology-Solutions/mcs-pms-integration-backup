import { csvMoney } from '@/lib/export/download-csv'
import type { PayRunLineRow, PayRunRow } from '@/lib/payroll/types'
import { formatPeriodLabel, roundMoney } from '@/lib/payroll/calculate'
import { otherDeductionsExcludingStatutory } from '@/lib/payroll/ssnit'

function periodLabel(run: PayRunRow): string {
  return run.periodStart && run.periodEnd
    ? formatPeriodLabel(run.periodStart, run.periodEnd)
    : run.payPeriodId
}

function includedLines(lines: PayRunLineRow[]): PayRunLineRow[] {
  return lines.filter((line) => line.status !== 'excluded')
}

function money(value: number): string {
  return csvMoney(roundMoney(value))
}

function lineStatusLabel(status: string): string {
  if (status === 'paid') return 'Paid'
  if (status === 'excluded') return 'Excluded'
  return 'Unpaid'
}

export function buildPayRunCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period = periodLabel(input.run)
  const header = [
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
  ]

  const rows = includedLines(input.lines).map((line) => {
    const provident = line.provident ?? 0
    const other = otherDeductionsExcludingStatutory(
      line.deductions,
      line.ssnitEmployee,
      line.paye,
      provident,
    )
    return [
      input.hotelName,
      period,
      line.staffName,
      line.staffSpecialty || line.staffRole,
      money(line.basePay),
      money(line.commission),
      money(line.allowances),
      money(other),
      money(line.ssnitEmployee),
      money(line.ssnitEmployer),
      money(line.ssnitEmployee + line.ssnitEmployer),
      money(provident),
      money(line.paye),
      money(line.netPay),
      lineStatusLabel(line.status),
      line.tin ?? '',
      line.ssnitNumber ?? '',
      line.momoNumber ?? '',
      line.bankName ?? '',
      line.bankAccount ?? '',
    ]
  })

  return [header, ...rows]
}

export function buildMoMoPaymentChecklist(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period = periodLabel(input.run)
  return [
    ['Hotel', 'Period', 'Staff', 'Net pay (GHS)', 'MoMo number', 'Bank name', 'Bank account', 'Paid?'],
    ...includedLines(input.lines).map((line) => [
      input.hotelName,
      period,
      line.staffName,
      money(line.netPay),
      line.momoNumber ?? '',
      line.bankName ?? '',
      line.bankAccount ?? '',
      line.status === 'paid' ? 'Yes' : '',
    ]),
  ]
}

/** Accountant CSV: PAYE withheld per staff for a paid run. */
export function buildPayeWithholdingCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period = periodLabel(input.run)
  return [
    ['Hotel', 'Period', 'Staff', 'TIN', 'Gross cash', 'SSNIT staff', 'PAYE', 'Net pay'],
    ...includedLines(input.lines).map((line) => [
      input.hotelName,
      period,
      line.staffName,
      line.tin ?? '',
      money(line.basePay + line.commission + line.allowances),
      money(line.ssnitEmployee),
      money(line.paye),
      money(line.netPay),
    ]),
  ]
}

/** Accountant CSV: SSNIT remittance (staff + employer) for a paid run. */
export function buildSsnitRemittanceCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period = periodLabel(input.run)
  return [
    [
      'Hotel',
      'Period',
      'Staff',
      'SSNIT number',
      'Basic pay',
      'Staff contribution',
      'Employer contribution',
      'Remittance',
    ],
    ...includedLines(input.lines).map((line) => [
      input.hotelName,
      period,
      line.staffName,
      line.ssnitNumber ?? '',
      money(line.basePay),
      money(line.ssnitEmployee),
      money(line.ssnitEmployer),
      money(line.ssnitEmployee + line.ssnitEmployer),
    ]),
  ]
}
