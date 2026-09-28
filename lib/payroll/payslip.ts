import { jsPDF } from 'jspdf'
import { amountInWordsCedis } from '@/lib/export/amount-in-words'
import {
  drawAmountInWords,
  drawBillToBlock,
  drawHotelContactBlock,
  drawInvoiceLineTable,
  drawInvoiceNoteAndTotals,
  drawInvoicePaymentFooter,
  drawSheetHeader,
  drawSheetMetaStrip,
  drawSheetPageFooters,
  formatSheetDateTime,
  resolveSheetHotel,
  type SheetLineItem,
} from '@/lib/export/sheet-chrome'
import type { ExportHotelInfo } from '@/lib/export/types'
import { formatPeriodLabel, roundMoney } from '@/lib/payroll/calculate'
import { computeChargeableIncome } from '@/lib/payroll/paye'
import { otherDeductionsExcludingStatutory } from '@/lib/payroll/ssnit'
import type { CommissionEntryRow, PayRunLineRow, PayRunRow } from '@/lib/payroll/types'

function periodLabel(run: PayRunRow): string {
  return run.periodStart && run.periodEnd
    ? formatPeriodLabel(run.periodStart, run.periodEnd)
    : 'Pay period'
}

function payslipNumber(run: PayRunRow, line: PayRunLineRow): string {
  const stamp = (run.periodStart ?? run.id).replace(/-/g, '')
  return `PS/${stamp}/${line.id.slice(0, 6).toUpperCase()}`
}

function payslipMethod(input: {
  momoLast4?: string | null
  bankName?: string | null
  bankLast4?: string | null
}): string {
  if (input.momoLast4) return `Mobile Money ${input.momoLast4}`
  if (input.bankLast4) {
    return input.bankName ? `${input.bankName} ${input.bankLast4}` : `Bank ${input.bankLast4}`
  }
  return 'Unspecified'
}

function fallbackHotel(input: { hotel?: ExportHotelInfo; hotelName?: string }): ExportHotelInfo {
  return resolveSheetHotel(
    input.hotel ??
      ({
        name: input.hotelName ?? 'Property',
        address: null,
        city: null,
        region: null,
        vatRegistrationNumber: null,
      } satisfies ExportHotelInfo),
  )
}

export async function downloadPayslipPdf(input: {
  hotel: ExportHotelInfo
  hotelName?: string
  run: PayRunRow
  line: PayRunLineRow
  commissions?: CommissionEntryRow[]
  momoLast4?: string | null
  bankName?: string | null
  bankLast4?: string | null
  ytdNet?: number | null
}): Promise<void> {
  const hotel = fallbackHotel(input)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const generatedAt = new Date().toISOString()
  const period = periodLabel(input.run)
  const issuedAt = input.run.paidAt ?? input.run.approvedAt ?? generatedAt
  const otherDeductions = otherDeductionsExcludingStatutory(
    input.line.deductions,
    input.line.ssnitEmployee,
    input.line.paye,
  )
  const gross = roundMoney(input.line.basePay + input.line.commission + input.line.allowances)
  const chargeable = computeChargeableIncome(gross, input.line.ssnitEmployee)
  const slipNo = payslipNumber(input.run, input.line)

  await drawSheetHeader(doc, hotel, {
    badge: 'PAYSLIP',
    rightSubtitle: slipNo,
  })

  let y = 44
  y = drawHotelContactBlock(doc, hotel, y)
  y = drawSheetMetaStrip(
    doc,
    y,
    { label: 'ISSUED', value: formatSheetDateTime(issuedAt) },
    { label: 'GENERATED', value: formatSheetDateTime(generatedAt) },
  )

  const billDetails = [
    input.line.staffSpecialty || input.line.staffRole,
    input.line.tin ? `Tax ID: ${input.line.tin}` : '',
    input.line.ssnitNumber ? `SSNIT: ${input.line.ssnitNumber}` : '',
    `Stay: ${period}`,
    input.ytdNet != null
      ? `YTD net (calendar year): GHC ${input.ytdNet.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : '',
  ]
  y = drawBillToBlock(doc, y, input.line.staffName, billDetails)

  const lineItems: SheetLineItem[] = [
    { product: 'Base pay', qty: 1, rate: input.line.basePay, amount: input.line.basePay },
  ]
  if (input.commissions && input.commissions.length > 0) {
    for (const c of input.commissions) {
      lineItems.push({
        product: `${c.accruedOn} · ${c.description}`,
        qty: 1,
        rate: c.amount,
        amount: c.amount,
      })
    }
  } else {
    lineItems.push({
      product: 'Commission',
      qty: 1,
      rate: input.line.commission,
      amount: input.line.commission,
    })
  }
  if (input.line.allowances !== 0) {
    lineItems.push({
      product: 'Allowances',
      qty: 1,
      rate: input.line.allowances,
      amount: input.line.allowances,
    })
  }
  ;({ y } = drawInvoiceLineTable(doc, y, lineItems))

  const breakdown: Array<[string, number]> = [
    ['SSNIT (staff 5.5%)', input.line.ssnitEmployee],
    ['PAYE', input.line.paye],
  ]
  if (otherDeductions > 0) {
    breakdown.push(['Other deductions', otherDeductions])
  }

  y = drawInvoiceNoteAndTotals(doc, y, {
    note: `1. Chargeable income is GHC ${chargeable.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (gross less staff SSNIT 5.5%). PAYE uses 2026 GRA monthly bands. Employer SSNIT 13% of basic is the hotel’s contribution and is not deducted from this slip.`,
    subtotal: gross,
    breakdown,
    grandLabel: 'Grand Total',
    grandTotal: input.line.netPay,
    balanceLabel: 'Balance',
    balance: input.line.status === 'paid' ? 0 : input.line.netPay,
    method: payslipMethod(input),
    status: input.line.status.toUpperCase(),
    statusPaid: input.line.status === 'paid',
  })

  y = drawAmountInWords(doc, y, amountInWordsCedis(input.line.netPay))
  await drawInvoicePaymentFooter(doc, y)
  drawSheetPageFooters(doc, hotel, generatedAt, 'Thank you for staying with us.')

  const safeName = input.line.staffName.replace(/[^\w.-]+/g, '_')
  doc.save(`payslip-${safeName}.pdf`)
}

export async function downloadPayRunSummaryPdf(input: {
  hotel: ExportHotelInfo
  hotelName?: string
  run: PayRunRow
  lines: PayRunLineRow[]
}): Promise<void> {
  const hotel = fallbackHotel(input)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const generatedAt = new Date().toISOString()
  const period = periodLabel(input.run)
  const issuedAt = input.run.paidAt ?? input.run.approvedAt ?? generatedAt
  const included = input.lines.filter((l) => l.status !== 'excluded')
  const slipNo = `PR/${(input.run.periodStart ?? input.run.id).replace(/-/g, '')}`

  await drawSheetHeader(doc, hotel, {
    badge: 'PAYSLIP',
    rightSubtitle: slipNo,
  })

  let y = 44
  y = drawHotelContactBlock(doc, hotel, y)
  y = drawSheetMetaStrip(
    doc,
    y,
    { label: 'ISSUED', value: formatSheetDateTime(issuedAt) },
    { label: 'GENERATED', value: formatSheetDateTime(generatedAt) },
  )
  y = drawBillToBlock(doc, y, hotel.name, [`Payroll summary · ${period}`, `Status: ${input.run.status}`])

  const lineItems: SheetLineItem[] = included.map((line) => ({
    product: line.staffName,
    qty: 1,
    rate: line.netPay,
    amount: line.netPay,
  }))
  ;({ y } = drawInvoiceLineTable(doc, y, lineItems))

  y = drawInvoiceNoteAndTotals(doc, y, {
    note: '1. This summary lists net pay per staff. Individual slips use the same invoice sheet for statutory detail.',
    subtotal: input.run.totalNet + input.run.totalDeductions,
    breakdown: [
      ['PAYE', input.run.totalPaye],
      ['Staff SSNIT', input.run.totalSsnitEmployee],
      ['Employer SSNIT', input.run.totalSsnitEmployer],
    ],
    grandLabel: 'Grand Total',
    grandTotal: input.run.totalNet,
    balanceLabel: 'Balance',
    balance: input.run.status === 'paid' ? 0 : input.run.totalNet,
    method: 'Payroll run',
    status: input.run.status.toUpperCase(),
    statusPaid: input.run.status === 'paid',
  })

  y = drawAmountInWords(doc, y, amountInWordsCedis(input.run.totalNet))
  await drawInvoicePaymentFooter(doc, y)
  drawSheetPageFooters(doc, hotel, generatedAt, 'Thank you for staying with us.')

  doc.save(`payroll-summary-${input.run.periodStart ?? input.run.id}.pdf`)
}
