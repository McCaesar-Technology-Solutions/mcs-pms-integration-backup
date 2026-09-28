import { describe, expect, it } from 'vitest'
import { graInvoiceTotals } from '@/lib/data/gra-reports'
import { buildGraCsvContent } from '@/lib/export/gra-export'
import { reservationPaymentLabel, reservationStatusLabel } from '@/lib/reservations/lifecycle'
import {
  csvDate,
  csvFilename,
  csvMoney,
  csvPeriodFilename,
  csvZipFilename,
  rowsToCsv,
} from '@/lib/export/download-csv'
import type { GraReportRow } from '@/lib/data/gra-reports'
import type { DbInvoice } from '@/types'

describe('csv writer', () => {
  it('quotes commas and escaped quotes', () => {
    expect(rowsToCsv([['Ada, "Lee"', 'plain']])).toBe('\uFEFF"Ada, ""Lee""",plain')
  })

  it('prefixes formula-like text and leaves negative numbers numeric', () => {
    expect(rowsToCsv([['=SUM(A1)', '-12.50', '@guest']])).toBe("\uFEFF'=SUM(A1),-12.50,'@guest")
  })

  it('joins rows with CRLF and a UTF-8 BOM', () => {
    expect(rowsToCsv([['a'], ['b']])).toBe('\uFEFFa\r\nb')
  })

  it('formats money and dates for later exports', () => {
    expect(csvMoney(10)).toBe('10.00')
    expect(csvMoney(1.2)).toBe('1.20')
    expect(csvMoney(null)).toBe('0.00')
    expect(csvDate('2026-09-27T15:04:00.000Z')).toBe('2026-09-27')
    expect(csvDate('2026-09-27')).toBe('2026-09-27')
    expect(csvDate('not-a-date')).toBe('')
  })

  it('builds a hotel-scoped filename', () => {
    const day = new Date('2026-09-27T12:00:00.000Z')
    expect(csvFilename('MoJo Apartments', 'invoices', day)).toBe(
      'mojo-apartments-invoices-2026-09-27.csv',
    )
    expect(csvFilename('', 'invoices', day)).toBe('invoices-2026-09-27.csv')
    expect(csvZipFilename('MoJo Apartments', 'gra-periods', day)).toBe(
      'mojo-apartments-gra-periods-2026-09-27.zip',
    )
    expect(csvPeriodFilename('MoJo Apartments', 'GRA-2026-09.csv')).toBe(
      'mojo-apartments-GRA-2026-09.csv',
    )
    expect(csvPeriodFilename('', 'GRA-2026-09.csv')).toBe('GRA-2026-09.csv')
  })
})

describe('screen labels for CSV', () => {
  it('uses the reservation badge words', () => {
    expect(reservationStatusLabel('checked_in')).toBe('In house')
    expect(reservationStatusLabel('walk_in')).toBe('Walk In')
    expect(reservationPaymentLabel('deposit_paid')).toBe('Pre-arrival paid')
  })

  it('keeps GRA period money unrounded', () => {
    expect(
      graInvoiceTotals([
        {
          id: 'inv-1',
          hotel_id: 'hotel-1',
          reservation_id: null,
          guest_id: null,
          guest_name: 'Ada',
          invoice_number: 'INV-1',
          subtotal: 10,
          vat_amount: 1,
          nhil_amount: 0.5,
          getfund_amount: 0,
          covid_levy_amount: 0,
          elevy_amount: 0,
          tourism_levy_amount: 0,
          total_amount: 11.5,
          payment_method: null,
          payment_status: 'paid',
          amount_paid: 11.5,
          issued_at: '2026-09-01T10:00:00.000Z',
          due_at: null,
          paid_at: null,
        },
      ]),
    ).toEqual({ revenue: 11.5, tax: 1.5 })
  })
})

describe('GRA csv', () => {
  it('escapes guest names through the shared writer', () => {
    const report: GraReportRow = {
      id: '2026-09',
      yearMonth: '2026-09',
      month: 'September 2026',
      totalRevenue: 120,
      taxAmount: 20,
      invoicesIssued: 1,
      invoicesPaid: 1,
      status: 'approved',
    }
    const invoice = {
      id: 'inv-1',
      hotel_id: 'hotel-1',
      reservation_id: null,
      guest_id: null,
      guest_name: 'Ada, "Lee"',
      invoice_number: 'INV-1',
      subtotal: 100,
      vat_amount: 0,
      nhil_amount: 0,
      getfund_amount: 0,
      covid_levy_amount: 0,
      elevy_amount: 0,
      tourism_levy_amount: 0,
      total_amount: 100,
      payment_method: null,
      payment_status: 'paid',
      amount_paid: 100,
      issued_at: '2026-09-01T10:00:00.000Z',
      due_at: null,
      paid_at: null,
    } satisfies DbInvoice

    const other = {
      ...invoice,
      id: 'inv-2',
      invoice_number: 'INV-2',
      guest_name: 'Kojo',
      subtotal: 40,
      nhil_amount: 1,
      vat_amount: 2,
      total_amount: 43,
    } satisfies DbInvoice

    const csv = buildGraCsvContent(report, [invoice, other])
    expect(csv.startsWith('\uFEFFInvoice Number,Guest Name,')).toBe(true)
    expect(csv).toContain('"Ada, ""Lee"""')
    expect(csv).toContain('\r\n')
    expect(csv).not.toContain('SUMMARY')
    const lines = csv.replace(/^\uFEFF/, '').split('\r\n')
    expect(lines.at(-1)?.startsWith('Total,')).toBe(true)
    expect(lines.at(-1)).toContain('140.00')
    expect(lines.at(-1)).toContain('143.00')
  })
})
