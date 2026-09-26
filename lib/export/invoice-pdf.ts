import { jsPDF } from 'jspdf'
import { amountInWordsCedis } from '@/lib/export/amount-in-words'
import { invoiceProductLabel } from '@/lib/invoices/product-label'
import { displayBillToName } from '@/lib/billing/bill-to'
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
  sheetMoney as money,
} from '@/lib/export/sheet-chrome'
import type { ExportHotelInfo, InvoiceExportRow } from '@/lib/export/types'
import { openWhatsAppChat, whatsAppHref } from '@/lib/phone'
import {
  defaultHotelTaxRates,
  formatTaxPercent,
  invoiceHasTaxBreakdown,
  PAYMENT_METHOD_LABELS,
} from '@/lib/tax'

function productLabel(invoice: InvoiceExportRow): string {
  return invoiceProductLabel({
    roomNumber: invoice.roomNumber,
    nights: invoice.nights,
    roomCategoryName: invoice.roomCategoryName,
  })
}

function formatStayDate(d: string): string {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function paymentLabel(method: string | null): string {
  if (!method) return 'Unspecified'
  return PAYMENT_METHOD_LABELS[method] ?? method.replace(/_/g, ' ')
}

function invoiceFileName(invoice: InvoiceExportRow): string {
  return `${invoice.invoiceNumber.replace(/\//g, '-')}.pdf`
}

function invoiceWhatsAppMessage(hotel: ExportHotelInfo, invoice: InvoiceExportRow): string {
  const status = invoice.paymentStatus === 'paid' ? 'paid' : 'issued'
  return [
    `Hi ${displayBillToName(invoice.guestName, invoice.billToName)},`,
    '',
    `Here is your ${status} invoice from ${hotel.name}.`,
    `Invoice: ${invoice.invoiceNumber}`,
    `Amount: ${money(invoice.total)}`,
    invoice.issuedAt ? `Date: ${formatSheetDateTime(invoice.issuedAt)}` : null,
    '',
    'Please find the PDF attached (or attach the downloaded invoice to this chat).',
    'Thank you for staying with us.',
  ]
    .filter(Boolean)
    .join('\n')
}

async function buildInvoicePdf(hotelInput: ExportHotelInfo, invoice: InvoiceExportRow): Promise<jsPDF> {
  const hotel = resolveSheetHotel(hotelInput)
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const showTax = invoiceHasTaxBreakdown(invoice)
  const generatedAt = new Date().toISOString()

  await drawSheetHeader(doc, hotel, {
    badge: showTax ? 'TAX INVOICE' : 'INVOICE',
    rightSubtitle: invoice.invoiceNumber,
  })

  let y = 44
  y = drawHotelContactBlock(doc, hotel, y)
  y = drawSheetMetaStrip(
    doc,
    y,
    {
      label: 'ISSUED',
      value: invoice.issuedAt ? formatSheetDateTime(invoice.issuedAt) : formatSheetDateTime(generatedAt),
    },
    { label: 'GENERATED', value: formatSheetDateTime(generatedAt) },
  )

  const billTo = displayBillToName(invoice.guestName, invoice.billToName)
  const billDetails: string[] = []
  if (billTo.trim().toLowerCase() !== invoice.guestName.trim().toLowerCase()) {
    billDetails.push(`Guest: ${invoice.guestName}`)
  }
  if (invoice.roomNumber) billDetails.push(`Room ${invoice.roomNumber}`)
  if (invoice.guestPhone) billDetails.push(invoice.guestPhone)
  if (invoice.guestTaxId) billDetails.push(`Tax ID: ${invoice.guestTaxId}`)
  if (invoice.checkIn && invoice.checkOut) {
    const nights = invoice.nights ?? 1
    billDetails.push(
      `Stay: ${formatStayDate(invoice.checkIn)} – ${formatStayDate(invoice.checkOut)} (${nights} night${nights === 1 ? '' : 's'})`,
    )
  }
  y = drawBillToBlock(doc, y, billTo, billDetails)

  const discountAmount = Math.max(0, Number(invoice.discountAmount ?? 0))
  const accommodation = discountAmount > 0 ? invoice.subtotal + discountAmount : invoice.subtotal
  const lineItems = [
    {
      product: productLabel(invoice),
      qty: 1,
      rate: accommodation,
      amount: accommodation,
    },
  ]
  if (discountAmount > 0) {
    const reason = invoice.discountReason?.trim()
    lineItems.push({
      product: reason ? `Discount — ${reason}` : 'Discount',
      qty: 1,
      rate: -discountAmount,
      amount: -discountAmount,
    })
  }
  ;({ y } = drawInvoiceLineTable(doc, y, lineItems))

  const taxBreakdown: Array<[string, number]> = []
  if (showTax) {
    const rates = invoice.taxSnapshot ?? defaultHotelTaxRates()
    const taxRows: [string, number][] = [
      [`NHIL (${formatTaxPercent(rates.nhil)})`, invoice.nhil],
      [`GETFund (${formatTaxPercent(rates.getfund)})`, invoice.getfund],
    ]
    if (invoice.covid > 0) {
      taxRows.push([`COVID-19 levy (${formatTaxPercent(rates.covid)})`, invoice.covid])
    }
    taxRows.push([`VAT (${formatTaxPercent(rates.vat)})`, invoice.vat])
    if ((invoice.elevy ?? 0) > 0 || rates.elevy > 0) {
      taxRows.push([`E-Levy (${formatTaxPercent(rates.elevy)})`, invoice.elevy])
    }
    if ((invoice.tourism ?? 0) > 0 || rates.tourism > 0) {
      taxRows.push([`Tourism levy (${formatTaxPercent(rates.tourism)})`, invoice.tourism ?? 0])
    }
    for (const row of taxRows) {
      if (row[1] <= 0 && !row[0].startsWith('VAT')) continue
      taxBreakdown.push(row)
    }
  }

  const amountPaid = Math.max(0, Number(invoice.amountPaid ?? 0))
  const balance = Math.max(0, Math.round((invoice.total - amountPaid) * 100) / 100)
  y = drawInvoiceNoteAndTotals(doc, y, {
    note: '1. Full payment is required before guests are allowed to check in.',
    subtotal: invoice.subtotal,
    breakdown: taxBreakdown,
    grandLabel: 'Grand Total',
    grandTotal: invoice.total,
    balanceLabel: 'Balance',
    balance,
    method: paymentLabel(invoice.paymentMethod),
    status: (invoice.paymentStatus ?? 'pending').toUpperCase(),
    statusPaid: invoice.paymentStatus === 'paid',
  })

  y = drawAmountInWords(doc, y, amountInWordsCedis(invoice.total))
  y = await drawInvoicePaymentFooter(doc, y)
  drawSheetPageFooters(doc, hotel, generatedAt, 'Thank you for staying with us.')

  return doc
}

export async function downloadInvoicePdf(
  hotel: ExportHotelInfo,
  invoice: InvoiceExportRow,
): Promise<void> {
  const doc = await buildInvoicePdf(hotel, invoice)
  doc.save(invoiceFileName(invoice))
}

export async function printInvoicePdf(
  hotel: ExportHotelInfo,
  invoice: InvoiceExportRow,
): Promise<void> {
  const doc = await buildInvoicePdf(hotel, invoice)
  doc.autoPrint()
  const blobUrl = doc.output('bloburl')
  const printWindow = window.open(blobUrl, '_blank')
  if (!printWindow) {
    doc.save(invoiceFileName(invoice))
  }
}

export type ShareInvoiceWhatsAppResult =
  | { ok: true; mode: 'whatsapp' }
  | { ok: false; error: string }

/**
 * Open the recipient’s WhatsApp chat with a prefilled invoice message, then
 * download the PDF so it can be attached in that chat.
 *
 * Opens the chat immediately (same tap) so the browser does not drop the
 * click-to-chat navigation after PDF generation.
 *
 * Pass `options.phone` to send to a number other than the guest record.
 */
export async function shareInvoiceViaWhatsApp(
  hotel: ExportHotelInfo,
  invoice: InvoiceExportRow,
  options?: { phone?: string | null },
): Promise<ShareInvoiceWhatsAppResult> {
  const phone = options?.phone?.trim() || invoice.guestPhone?.trim()
  if (!phone) {
    return { ok: false, error: 'Enter a phone number to send the invoice.' }
  }

  const message = invoiceWhatsAppMessage(hotel, invoice)
  if (!whatsAppHref(phone, message)) {
    return { ok: false, error: 'Phone number is not valid for WhatsApp.' }
  }

  const opened = openWhatsAppChat(phone, message)
  if (!opened) {
    return { ok: false, error: 'Could not open WhatsApp for this number.' }
  }

  const doc = await buildInvoicePdf(hotel, invoice)
  doc.save(invoiceFileName(invoice))
  return { ok: true, mode: 'whatsapp' }
}
