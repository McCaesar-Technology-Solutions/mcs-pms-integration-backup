import { describe, expect, it } from 'vitest'
import { mapGuestPortalStayInvoices } from '@/lib/data/guest-portal'
import { stayInvoiceDisplayDates } from '@/lib/billing/stay-periods'

describe('guest portal stay invoices', () => {
  it('labels Stay and Extension and keeps original period dates', () => {
    const invoices = mapGuestPortalStayInvoices([
      {
        id: 'stay',
        invoice_number: 'INV-1',
        total_amount: 300,
        payment_status: 'paid',
        issued_at: '2026-06-17T10:00:00Z',
        paid_at: '2026-06-17T10:00:00Z',
        reservation_id: 'res-1',
        billing_period_start: '2026-06-17',
        billing_period_end: '2026-06-20',
        reservations: { check_in: '2026-06-17', check_out: '2026-06-23' },
      },
      {
        id: 'ext',
        invoice_number: 'INV-2',
        total_amount: 200,
        payment_status: 'pending',
        issued_at: '2026-06-20T10:00:00Z',
        paid_at: null,
        reservation_id: 'res-1',
        billing_period_start: '2026-06-20',
        billing_period_end: '2026-06-23',
        reservations: { check_in: '2026-06-17', check_out: '2026-06-23' },
      },
    ])

    expect(invoices.map((row) => row.periodLabel)).toEqual(['Stay', 'Extension 1 of 1'])
    expect(invoices[0]).toMatchObject({
      periodStart: '2026-06-17',
      periodEnd: '2026-06-20',
    })
  })

  it('prints the invoice period on a receipt, not the extended stay', () => {
    expect(
      stayInvoiceDisplayDates(
        { billing_period_start: '2026-06-17', billing_period_end: '2026-06-20' },
        { check_in: '2026-06-17', check_out: '2026-06-23' },
      ),
    ).toEqual({ checkIn: '2026-06-17', checkOut: '2026-06-20' })
  })
})
