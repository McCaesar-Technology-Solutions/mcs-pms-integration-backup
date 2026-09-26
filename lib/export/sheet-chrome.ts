import { jsPDF } from 'jspdf'
import { withInvoiceHotelContact } from '@/lib/export/invoice-hotel-contact'
import type { ExportHotelInfo } from '@/lib/export/types'

/** Brand tokens — match invoice sheet / app/globals.css */
export const SHEET_BRAND = {
  purpleInk: [42, 13, 92] as const,
  purpleDeep: [72, 16, 168] as const,
  purple: [91, 24, 199] as const,
  gold: [212, 166, 46] as const,
  soft: [245, 243, 255] as const,
  muted: [92, 74, 128] as const,
  line: [221, 214, 254] as const,
  white: [255, 255, 255] as const,
  success: [16, 125, 72] as const,
}

const LOGO_PATH = '/icons/icon-192.png'
const PAYMENT_FOOTER_PATH = '/invoice/payment-footer.png'
let logoDataUrlCache: string | null = null
let paymentFooterDataUrlCache: string | null = null

export const INVOICE_PAYMENT_DETAILS = {
  payableTo: 'Mojo Apartment',
  banking:
    'Bank Account Details: UMB. Tema Main Branch. Account No. 1111091022012. Swift: MBGHGHAC. Sort Code: 100102',
  momoName: 'Mojo Apartment',
  momoNumber: '0530541766',
} as const

export function sheetMoney(value: number): string {
  return `GHC ${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function sheetMoneyPlain(value: number): string {
  return value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatSheetDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function drawLabeledLine(
  doc: jsPDF,
  label: string,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
): number {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(7.5)
  doc.setTextColor(...SHEET_BRAND.muted)
  const labelText = `${label}: `
  doc.text(labelText, x, y)
  const labelW = doc.getTextWidth(labelText)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  const lines = doc.splitTextToSize(value, Math.max(20, maxWidth - labelW)) as string[]
  doc.text(lines, x + labelW, y)
  return y + Math.max(1, lines.length) * 4.2
}

export async function loadBrandLogo(): Promise<string | null> {
  if (logoDataUrlCache) return logoDataUrlCache
  if (typeof fetch === 'undefined') return null
  try {
    const res = await fetch(LOGO_PATH)
    if (!res.ok) return null
    const blob = await res.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error('Failed to read logo'))
      reader.readAsDataURL(blob)
    })
    logoDataUrlCache = dataUrl
    return dataUrl
  } catch {
    return null
  }
}

export async function loadPaymentFooterImage(): Promise<string | null> {
  if (paymentFooterDataUrlCache) return paymentFooterDataUrlCache
  if (typeof fetch === 'undefined') return null
  try {
    const res = await fetch(PAYMENT_FOOTER_PATH)
    if (!res.ok) return null
    const blob = await res.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => reject(new Error('Failed to read payment footer'))
      reader.readAsDataURL(blob)
    })
    paymentFooterDataUrlCache = dataUrl
    return dataUrl
  } catch {
    return null
  }
}

/** Drawn fallback when the payment-footer image cannot be loaded. */
export function drawPaymentDetailsFallback(doc: jsPDF, x: number, y: number, width: number): number {
  const colW = width / 3
  const pad = 3
  const headerH = 6
  const bodyTop = y + headerH
  const linesPayable = doc.splitTextToSize(INVOICE_PAYMENT_DETAILS.payableTo, colW - pad * 2) as string[]
  const linesBank = doc.splitTextToSize(INVOICE_PAYMENT_DETAILS.banking, colW - pad * 2) as string[]
  const linesOther = doc.splitTextToSize(
    `Mobile Money Name : ${INVOICE_PAYMENT_DETAILS.momoName}\nMobile Money Number : ${INVOICE_PAYMENT_DETAILS.momoNumber}`,
    colW - pad * 2,
  ) as string[]
  const bodyH = Math.max(linesPayable.length, linesBank.length, linesOther.length) * 3.8 + pad * 2
  const boxH = headerH + bodyH

  doc.setDrawColor(180, 180, 180)
  doc.setLineWidth(0.3)
  doc.rect(x, y, width, boxH, 'S')
  doc.line(x + colW, y, x + colW, y + boxH)
  doc.line(x + colW * 2, y, x + colW * 2, y + boxH)
  doc.line(x, y + headerH, x + width, y + headerH)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(40, 40, 40)
  doc.text('Payable To', x + pad, y + 4.2)
  doc.text('Banking Details', x + colW + pad, y + 4.2)
  doc.text('Other Details', x + colW * 2 + pad, y + 4.2)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(50, 50, 50)
  doc.text(linesPayable, x + pad, bodyTop + pad + 2.5)
  doc.text(linesBank, x + colW + pad, bodyTop + pad + 2.5)
  doc.text(linesOther, x + colW * 2 + pad, bodyTop + pad + 2.5)

  return y + boxH
}

export function resolveSheetHotel(hotel: ExportHotelInfo): ExportHotelInfo {
  return withInvoiceHotelContact(hotel)
}

export async function drawSheetHeader(
  doc: jsPDF,
  hotel: ExportHotelInfo,
  options: { badge: string; rightSubtitle?: string },
): Promise<void> {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const logo = await loadBrandLogo()

  doc.setFillColor(...SHEET_BRAND.purpleDeep)
  doc.rect(0, 0, pageW, 36, 'F')
  doc.setFillColor(...SHEET_BRAND.gold)
  doc.rect(0, 36, pageW, 1.6, 'F')

  if (logo) {
    doc.addImage(logo, 'PNG', margin, 8, 16, 16)
  } else {
    doc.setFillColor(...SHEET_BRAND.gold)
    doc.roundedRect(margin, 10, 12, 12, 2, 2, 'F')
    doc.setTextColor(...SHEET_BRAND.purpleInk)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8)
    doc.text('M', margin + 6, 18, { align: 'center' })
  }

  const textLeft = margin + (logo ? 20 : 16)
  doc.setTextColor(...SHEET_BRAND.white)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text(hotel.name, textLeft, 16)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(230, 220, 255)
  if (hotel.vatRegistrationNumber) {
    doc.text(`VAT Reg: ${hotel.vatRegistrationNumber}`, textLeft, 23)
  }

  doc.setFillColor(...SHEET_BRAND.gold)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  const badgeW = doc.getTextWidth(options.badge) + 10
  doc.roundedRect(pageW - margin - badgeW, 10, badgeW, 7, 1.5, 1.5, 'F')
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text(options.badge, pageW - margin - badgeW / 2, 14.8, { align: 'center' })

  if (options.rightSubtitle) {
    doc.setTextColor(...SHEET_BRAND.white)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.text(options.rightSubtitle, pageW - margin, 24, { align: 'right' })
  }
}

export function drawHotelContactBlock(doc: jsPDF, hotel: ExportHotelInfo, y: number): number {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const contentW = pageW - margin * 2
  const contactMaxW = contentW - 8
  const contactLines =
    (hotel.address ? 1 : 0) + (hotel.location ? 1 : 0) + (hotel.phone || hotel.email ? 1 : 0)
  const contactH = 6 + contactLines * 4.6 + 3
  doc.setFillColor(...SHEET_BRAND.soft)
  doc.roundedRect(margin, y, contentW, contactH, 2, 2, 'F')

  let contactY = y + 5
  if (hotel.address) {
    contactY = drawLabeledLine(doc, 'Address', hotel.address, margin + 4, contactY, contactMaxW)
  }
  if (hotel.location) {
    contactY = drawLabeledLine(doc, 'Location', hotel.location, margin + 4, contactY, contactMaxW)
  }
  if (hotel.phone) {
    drawLabeledLine(doc, 'Tel', hotel.phone, margin + 4, contactY, contentW / 2 - 10)
  }
  if (hotel.email) {
    drawLabeledLine(doc, 'E-mail', hotel.email, margin + contentW / 2, contactY, contentW / 2 - 8)
  }
  return y + contactH + 6
}

export function drawSheetMetaStrip(
  doc: jsPDF,
  y: number,
  left: { label: string; value: string },
  right: { label: string; value: string },
): number {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const contentW = pageW - margin * 2
  doc.setFillColor(...SHEET_BRAND.soft)
  doc.roundedRect(margin, y, contentW, 16, 2, 2, 'F')

  doc.setFontSize(7)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(...SHEET_BRAND.muted)
  doc.text(left.label, margin + 4, y + 5.5)
  doc.text(right.label, margin + contentW / 2, y + 5.5)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text(left.value, margin + 4, y + 11.5)
  doc.text(right.value, margin + contentW / 2, y + 11.5)
  return y + 24
}

export function drawBillToBlock(
  doc: jsPDF,
  y: number,
  name: string,
  details: string[],
): number {
  const margin = 16
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...SHEET_BRAND.gold)
  doc.text('BILL TO', margin, y)
  y += 6

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text(name, margin, y)
  y += 5.5

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.muted)
  for (const line of details) {
    if (!line.trim()) continue
    doc.text(line, margin, y)
    y += 4.5
  }
  return y + 8
}

export type SheetLineItem = { product: string; qty: number; rate: number; amount: number }

export function drawInvoiceLineTable(
  doc: jsPDF,
  y: number,
  lineItems: SheetLineItem[],
): { y: number; qtySum: number; lineTotal: number; tableRight: number } {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const contentW = pageW - margin * 2
  const tableRight = pageW - margin
  const wSr = 14
  const wQty = 18
  const wRate = 30
  const wAmount = 32
  const wProduct = contentW - wSr - wQty - wRate - wAmount
  const col = {
    sr: margin,
    product: margin + wSr,
    qty: margin + wSr + wProduct,
    rate: margin + wSr + wProduct + wQty,
    amount: margin + wSr + wProduct + wQty + wRate,
    end: tableRight,
  }
  const pad = 2
  const rowH = 8
  const headerH = 8

  doc.setFillColor(...SHEET_BRAND.purple)
  doc.rect(margin, y, contentW, headerH, 'F')
  doc.setDrawColor(60, 40, 100)
  doc.setLineWidth(0.25)
  doc.rect(margin, y, contentW, headerH, 'S')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(8)
  doc.setTextColor(...SHEET_BRAND.white)
  doc.text('Sr no.', col.sr + pad, y + 5.3)
  doc.text('Product', col.product + pad, y + 5.3)
  doc.text('Qty', col.rate - pad, y + 5.3, { align: 'right' })
  doc.text('Rate', col.amount - pad, y + 5.3, { align: 'right' })
  doc.text('Amount', col.end - pad, y + 5.3, { align: 'right' })
  y += headerH

  const drawVLines = (top: number, bottom: number) => {
    doc.setDrawColor(160, 160, 170)
    doc.setLineWidth(0.2)
    for (const x of [col.product, col.qty, col.rate, col.amount]) {
      doc.line(x, top, x, bottom)
    }
  }

  let qtySum = 0
  let lineTotal = 0
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  lineItems.forEach((item, index) => {
    const top = y
    doc.setFillColor(...SHEET_BRAND.white)
    doc.rect(margin, top, contentW, rowH, 'F')
    doc.setDrawColor(160, 160, 170)
    doc.rect(margin, top, contentW, rowH, 'S')
    drawVLines(top, top + rowH)

    doc.setTextColor(...SHEET_BRAND.purpleInk)
    doc.text(String(index + 1), col.sr + pad, top + 5.3)
    const productLines = doc.splitTextToSize(item.product, wProduct - pad * 2) as string[]
    doc.text(productLines[0] ?? item.product, col.product + pad, top + 5.3)
    doc.text(sheetMoneyPlain(item.qty), col.rate - pad, top + 5.3, { align: 'right' })
    doc.text(sheetMoneyPlain(item.rate), col.amount - pad, top + 5.3, { align: 'right' })
    doc.text(sheetMoneyPlain(item.amount), col.end - pad, top + 5.3, { align: 'right' })
    qtySum += item.qty
    lineTotal += item.amount
    y += rowH
  })

  doc.setFillColor(235, 235, 238)
  doc.rect(margin, y, contentW, rowH, 'F')
  doc.setDrawColor(160, 160, 170)
  doc.rect(margin, y, contentW, rowH, 'S')
  drawVLines(y, y + rowH)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text('Total', col.product + pad, y + 5.3)
  doc.text(sheetMoneyPlain(qtySum), col.rate - pad, y + 5.3, { align: 'right' })
  doc.text('-', col.amount - pad, y + 5.3, { align: 'right' })
  doc.text(sheetMoneyPlain(lineTotal), col.end - pad, y + 5.3, { align: 'right' })
  return { y: y + rowH + 8, qtySum, lineTotal, tableRight }
}

export function drawInvoiceNoteAndTotals(
  doc: jsPDF,
  y: number,
  options: {
    note: string
    subtotal: number
    breakdown: Array<[string, number]>
    grandLabel: string
    grandTotal: number
    balanceLabel: string
    balance: number
    method: string
    status: string
    statusPaid: boolean
  },
): number {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const contentW = pageW - margin * 2
  const tableRight = pageW - margin
  const noteLeft = margin
  const noteW = contentW * 0.52
  const totalsW = contentW * 0.42
  const totalsLeft = pageW - margin - totalsW
  const blockTop = y

  doc.setDrawColor(...SHEET_BRAND.purple)
  doc.setLineWidth(0.5)
  doc.line(noteLeft, blockTop, noteLeft + noteW, blockTop)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text('Please Note', noteLeft, blockTop + 5)
  doc.line(noteLeft, blockTop + 7, noteLeft + noteW, blockTop + 7)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...SHEET_BRAND.muted)
  const noteLines = doc.splitTextToSize(options.note, noteW) as string[]
  doc.text(noteLines, noteLeft, blockTop + 12)

  let ty = blockTop
  doc.setDrawColor(...SHEET_BRAND.purple)
  doc.setLineWidth(0.5)
  doc.line(totalsLeft, ty, tableRight, ty)
  ty += 6

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text(sheetMoney(options.subtotal), tableRight, ty, { align: 'right' })
  ty += 5

  if (options.breakdown.length > 0) {
    doc.setFontSize(7.5)
    for (const [label, amount] of options.breakdown) {
      doc.setTextColor(...SHEET_BRAND.muted)
      doc.text(label, totalsLeft, ty)
      doc.setTextColor(...SHEET_BRAND.purpleInk)
      doc.text(sheetMoney(amount), tableRight, ty, { align: 'right' })
      ty += 4
    }
    ty += 2
  }

  const grandH = 8
  doc.setFillColor(...SHEET_BRAND.purple)
  doc.rect(totalsLeft, ty, totalsW, grandH, 'F')
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.white)
  doc.text(options.grandLabel, totalsLeft + 3, ty + 5.5)
  doc.text(sheetMoney(options.grandTotal), tableRight - 2, ty + 5.5, { align: 'right' })
  ty += grandH + 5

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text(options.balanceLabel, totalsLeft, ty)
  doc.text(sheetMoney(options.balance), tableRight, ty, { align: 'right' })
  ty += 5

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(7.5)
  doc.setTextColor(...SHEET_BRAND.muted)
  doc.text(`Method: ${options.method}`, totalsLeft, ty)
  if (options.statusPaid) {
    doc.setTextColor(...SHEET_BRAND.success)
  } else {
    doc.setTextColor(...SHEET_BRAND.purple)
  }
  doc.setFont('helvetica', 'bold')
  doc.text(options.status, tableRight, ty, { align: 'right' })

  return Math.max(blockTop + 12 + noteLines.length * 4, ty) + 10
}

export function drawAmountInWords(doc: jsPDF, y: number, words: string): number {
  const pageW = doc.internal.pageSize.getWidth()
  const margin = 16
  const contentW = pageW - margin * 2
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  const wordsLine = doc.splitTextToSize(`Amount In Words : ${words}`, contentW) as string[]
  doc.text(wordsLine, margin, y)
  return y + wordsLine.length * 4.5 + 6
}

export async function drawInvoicePaymentFooter(doc: jsPDF, y: number): Promise<number> {
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 16
  const contentW = pageW - margin * 2
  const paymentFooter = await loadPaymentFooterImage()
  const paymentImgAspect = 400 / 1008
  const paymentBlockH = contentW * paymentImgAspect
  const footerReserve = 18
  if (y + paymentBlockH + footerReserve > pageH) {
    doc.addPage()
    y = margin
  }

  if (paymentFooter) {
    doc.addImage(paymentFooter, 'PNG', margin, y, contentW, paymentBlockH)
    return y + paymentBlockH + 4
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...SHEET_BRAND.purpleInk)
  doc.text('Signature', pageW - margin, y + 10, { align: 'right' })
  doc.setDrawColor(...SHEET_BRAND.line)
  doc.line(pageW - margin - 45, y + 6, pageW - margin, y + 6)
  y += 16
  return drawPaymentDetailsFallback(doc, margin, y, contentW) + 4
}

export function drawSheetPageFooters(
  doc: jsPDF,
  hotel: ExportHotelInfo,
  generatedAt: string,
  lastPageNote: string,
): void {
  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 16
  const pageCount = doc.getNumberOfPages()
  const footerContact = [hotel.phone ? `Tel ${hotel.phone}` : null, hotel.email || null]
    .filter(Boolean)
    .join('  ·  ')
  for (let page = 1; page <= pageCount; page++) {
    doc.setPage(page)
    const footerY = pageH - 18
    doc.setDrawColor(...SHEET_BRAND.line)
    doc.setLineWidth(0.4)
    doc.line(margin, footerY, pageW - margin, footerY)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...SHEET_BRAND.muted)
    if (footerContact) {
      doc.text(footerContact, margin, footerY + 5)
    }
    doc.text(`Page ${page} of ${pageCount} · ${formatSheetDateTime(generatedAt)}`, pageW - margin, footerY + 5, {
      align: 'right',
    })
    if (page === pageCount) {
      doc.text(lastPageNote, margin, footerY + 10)
    }
  }
}
