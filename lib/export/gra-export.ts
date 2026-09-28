import { jsPDF } from 'jspdf'
import type { DbInvoice } from '@/types'
import type { ExportHotelInfo } from '@/lib/export/types'
import { csvMoney, csvPeriodFilename, downloadCsv, rowsToCsv } from '@/lib/export/download-csv'
import { formatInvoiceNumber } from '@/lib/invoices/numbering'
import { PAYMENT_METHOD_LABELS } from '@/lib/tax'
import type { GraReportRow } from '@/lib/data/gra-reports'

function money(value: number): string {
  return csvMoney(value)
}

function labelStatus(value: string | null | undefined): string {
  if (!value) return ''
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

function graPeriodFile(hotelName: string, yearMonth: string): string {
  return csvPeriodFilename(hotelName, `GRA-${yearMonth}.csv`)
}

function sumDisplayedMoney(lineRows: string[][], index: number): string {
  const cents = lineRows.reduce(
    (acc, line) => acc + Math.round(Number(line[index] || 0) * 100),
    0,
  )
  return money(cents / 100)
}

function invoicesForPeriod(invoices: DbInvoice[], yearMonth: string): DbInvoice[] {
  return invoices.filter((inv) => inv.issued_at?.startsWith(yearMonth))
}

const CSV_HEADER = [
  'Invoice Number',
  'Guest Name',
  'Bill To',
  'Guest Tax ID',
  'Issued Date',
  'Subtotal',
  'NHIL',
  'GETFund',
  'COVID Levy',
  'VAT',
  'E-Levy',
  'Tourism Levy',
  'Total',
  'Payment Status',
  'Payment Method',
]

function invoiceToCsvRow(inv: DbInvoice): string[] {
  const num = formatInvoiceNumber(inv)
  const issued = inv.issued_at ? inv.issued_at.slice(0, 10) : ''
  const method = inv.payment_method
    ? (PAYMENT_METHOD_LABELS[inv.payment_method] ?? inv.payment_method)
    : ''
  return [
    num,
    inv.guest_name,
    inv.bill_to_name?.trim() || inv.guest_name,
    inv.guest_tax_id ?? '',
    issued,
    money(inv.subtotal ?? 0),
    money(inv.nhil_amount ?? 0),
    money(inv.getfund_amount ?? 0),
    money(inv.covid_levy_amount ?? 0),
    money(inv.vat_amount ?? 0),
    money(inv.elevy_amount ?? 0),
    money(inv.tourism_levy_amount ?? 0),
    money(inv.total_amount ?? 0),
    labelStatus(inv.payment_status),
    method,
  ]
}

const MONEY_COLUMNS = [5, 6, 7, 8, 9, 10, 11, 12] as const

function totalsCsvRow(lineRows: string[][]): string[] {
  const row = Array<string>(CSV_HEADER.length).fill('')
  row[0] = 'Total'
  for (const index of MONEY_COLUMNS) {
    row[index] = sumDisplayedMoney(lineRows, index)
  }
  return row
}

function graCsvRows(report: GraReportRow, invoices: DbInvoice[]): string[][] {
  const lineRows = invoicesForPeriod(invoices, report.yearMonth).map(invoiceToCsvRow)
  return [CSV_HEADER, ...lineRows, totalsCsvRow(lineRows)]
}

export function downloadGraCsv(
  report: GraReportRow,
  invoices: DbInvoice[],
  hotelName = '',
): void {
  downloadCsv(graPeriodFile(hotelName, report.yearMonth), graCsvRows(report, invoices))
}

export function buildGraCsvContent(report: GraReportRow, invoices: DbInvoice[]): string {
  return rowsToCsv(graCsvRows(report, invoices))
}

export async function downloadGraAllZip(
  reports: GraReportRow[],
  invoices: DbInvoice[],
  filename = `GRA-all-periods-${new Date().getFullYear()}.zip`,
  hotelName = '',
): Promise<void> {
  const JSZip = (await import('jszip')).default
  const zip = new JSZip()

  for (const report of reports) {
    zip.file(graPeriodFile(hotelName, report.yearMonth), buildGraCsvContent(report, invoices))
  }

  const blob = await zip.generateAsync({ type: 'blob' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function downloadGraPdf(
  hotel: ExportHotelInfo,
  report: GraReportRow,
  invoices: DbInvoice[],
): void {
  const periodInvoices = invoicesForPeriod(invoices, report.yearMonth)
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' })
  const pageW = doc.internal.pageSize.getWidth()
  let y = 16

  doc.setFontSize(16)
  doc.setFont('helvetica', 'bold')
  doc.text(hotel.name, 14, y)
  y += 7
  doc.setFontSize(10)
  doc.setFont('helvetica', 'normal')
  doc.text('GRA Monthly Tax Report', 14, y)
  y += 5
  doc.text(`Period: ${report.month}`, 14, y)
  if (hotel.vatRegistrationNumber) {
    y += 5
    doc.text(`VAT Reg: ${hotel.vatRegistrationNumber}`, 14, y)
  }

  y += 10
  doc.setFont('helvetica', 'bold')
  doc.text(`Total revenue: GHS ${report.totalRevenue.toLocaleString()}`, 14, y)
  y += 6
  doc.text(`Total tax: GHS ${report.taxAmount.toLocaleString()}`, 14, y)
  y += 6
  doc.text(`Invoices: ${report.invoicesPaid}/${report.invoicesIssued} paid`, 14, y)
  y += 10

  const cols = [10, 40, 68, 86, 100, 114, 128, 142, 156, 172, 190, 212, 248]
  const headers = [
    'Invoice',
    'Guest',
    'Date',
    'Sub',
    'NHIL',
    'GETF',
    'COV',
    'VAT',
    'E-L',
    'Tour',
    'Total',
    'Status',
    'Method',
  ]

  doc.setFontSize(6.5)
  headers.forEach((h, i) => doc.text(h, cols[i], y))
  y += 2
  doc.setDrawColor(200)
  doc.line(10, y, pageW - 10, y)
  y += 4

  doc.setFont('helvetica', 'normal')
  for (const inv of periodInvoices) {
    if (y > 190) {
      doc.addPage()
      y = 16
    }
    const issued = inv.issued_at ? inv.issued_at.slice(0, 10) : '—'
    const method = inv.payment_method
      ? (PAYMENT_METHOD_LABELS[inv.payment_method] ?? inv.payment_method).slice(0, 12)
      : '—'
    const cells = [
      formatInvoiceNumber(inv).slice(0, 14),
      inv.guest_name.slice(0, 16),
      issued,
      money(inv.subtotal ?? 0),
      money(inv.nhil_amount ?? 0),
      money(inv.getfund_amount ?? 0),
      money(inv.covid_levy_amount ?? 0),
      money(inv.vat_amount ?? 0),
      money(inv.elevy_amount ?? 0),
      money(inv.tourism_levy_amount ?? 0),
      money(inv.total_amount ?? 0),
      (inv.payment_status ?? '—').slice(0, 8),
      method,
    ]
    cells.forEach((cell, i) => doc.text(cell, cols[i], y))
    y += 5
  }

  doc.save(`GRA-${report.yearMonth}.pdf`)
}
