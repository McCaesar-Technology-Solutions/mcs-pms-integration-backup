import type { PayRunLineRow, PayRunRow } from '@/lib/payroll/types'
import { formatPeriodLabel, roundMoney } from '@/lib/payroll/calculate'

export function buildPayRunCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period =
    input.run.periodStart && input.run.periodEnd
      ? formatPeriodLabel(input.run.periodStart, input.run.periodEnd)
      : input.run.payPeriodId

  const header = [
    ['Hotel', input.hotelName],
    ['Period', period],
    ['Status', input.run.status],
    ['Total net', String(input.run.totalNet)],
    ['SSNIT staff 5.5%', String(input.run.totalSsnitEmployee)],
    ['SSNIT employer 13%', String(input.run.totalSsnitEmployer)],
    ['SSNIT remittance 18.5%', String(roundMoney(input.run.totalSsnitEmployee + input.run.totalSsnitEmployer))],
    ['PAYE', String(input.run.totalPaye)],
    [],
    [
      'Staff',
      'Role',
      'Base pay',
      'Commission',
      'Allowances',
      'SSNIT staff',
      'SSNIT employer',
      'SSNIT remittance',
      'PAYE',
      'Deductions (incl. SSNIT + PAYE)',
      'Net pay',
      'Status',
      'TIN',
      'SSNIT number',
      'MoMo',
      'Bank name',
      'Bank account',
    ],
  ]

  const rows = input.lines
    .filter((l) => l.status !== 'excluded')
    .map((l) => [
      l.staffName,
      l.staffSpecialty || l.staffRole,
      String(l.basePay),
      String(l.commission),
      String(l.allowances),
      String(l.ssnitEmployee),
      String(l.ssnitEmployer),
      String(roundMoney(l.ssnitEmployee + l.ssnitEmployer)),
      String(l.paye),
      String(l.deductions),
      String(l.netPay),
      l.status,
      l.tin ?? '',
      l.ssnitNumber ?? '',
      l.momoNumber ?? '',
      l.bankName ?? '',
      l.bankAccount ?? '',
    ])

  return [...header, ...rows]
}

export function buildMoMoPaymentChecklist(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period =
    input.run.periodStart && input.run.periodEnd
      ? formatPeriodLabel(input.run.periodStart, input.run.periodEnd)
      : ''

  return [
    ['MoJo Payroll — payment checklist'],
    ['Hotel', input.hotelName],
    ['Period', period],
    [],
    ['Staff', 'Net pay (GHS)', 'MoMo number', 'Bank name', 'Bank account', 'Paid?'],
    ...input.lines
      .filter((l) => l.status !== 'excluded')
      .map((l) => [
        l.staffName,
        String(l.netPay),
        l.momoNumber ?? '',
        l.bankName ?? '',
        l.bankAccount ?? '',
        l.status === 'paid' ? 'Yes' : '',
      ]),
  ]
}

/** Accountant CSV: PAYE withheld per staff for a paid run. */
export function buildPayeWithholdingCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period =
    input.run.periodStart && input.run.periodEnd
      ? formatPeriodLabel(input.run.periodStart, input.run.periodEnd)
      : input.run.payPeriodId

  return [
    ['Hotel', input.hotelName],
    ['Period', period],
    ['Report', 'PAYE withholding'],
    ['Total PAYE', String(input.run.totalPaye)],
    [],
    ['Staff', 'TIN', 'Gross cash', 'SSNIT staff', 'PAYE', 'Net pay'],
    ...input.lines
      .filter((l) => l.status !== 'excluded')
      .map((l) => [
        l.staffName,
        l.tin ?? '',
        String(roundMoney(l.basePay + l.commission + l.allowances)),
        String(l.ssnitEmployee),
        String(l.paye),
        String(l.netPay),
      ]),
  ]
}

/** Accountant CSV: SSNIT remittance (staff + employer) for a paid run. */
export function buildSsnitRemittanceCsv(input: {
  hotelName: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): string[][] {
  const period =
    input.run.periodStart && input.run.periodEnd
      ? formatPeriodLabel(input.run.periodStart, input.run.periodEnd)
      : input.run.payPeriodId

  return [
    ['Hotel', input.hotelName],
    ['Period', period],
    ['Report', 'SSNIT remittance'],
    ['Staff SSNIT', String(input.run.totalSsnitEmployee)],
    ['Employer SSNIT', String(input.run.totalSsnitEmployer)],
    [
      'Total remittance',
      String(roundMoney(input.run.totalSsnitEmployee + input.run.totalSsnitEmployer)),
    ],
    [],
    [
      'Staff',
      'SSNIT number',
      'Basic pay',
      'Staff contribution',
      'Employer contribution',
      'Remittance',
    ],
    ...input.lines
      .filter((l) => l.status !== 'excluded')
      .map((l) => [
        l.staffName,
        l.ssnitNumber ?? '',
        String(l.basePay),
        String(l.ssnitEmployee),
        String(l.ssnitEmployer),
        String(roundMoney(l.ssnitEmployee + l.ssnitEmployer)),
      ]),
  ]
}
