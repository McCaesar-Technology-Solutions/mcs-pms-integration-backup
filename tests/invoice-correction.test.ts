import { describe, expect, it } from 'vitest'
import { canCorrectInvoiceDetails, planInvoiceCorrection } from '@/lib/billing/invoice-correction'
import { defaultHotelTaxRates, noTaxInvoice } from '@/lib/tax'

const rates = defaultHotelTaxRates()
const plain = noTaxInvoice(100)

describe('canCorrectInvoiceDetails', () => {
  it('allows owner and manager only', () => {
    expect(canCorrectInvoiceDetails('owner')).toBe(true)
    expect(canCorrectInvoiceDetails('manager')).toBe(true)
    expect(canCorrectInvoiceDetails('receptionist')).toBe(false)
    expect(canCorrectInvoiceDetails('technician')).toBe(false)
  })
})

describe('planInvoiceCorrection', () => {
  it('rejects a refunded invoice', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'refunded',
      subtotal: 100,
      totalAmount: 100,
      amountPaid: 100,
      includeTax: true,
      currentlyIncludesTax: false,
      dueDate: '2026-10-20',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: plain,
    })
    expect(result.ok).toBe(false)
  })

  it('adds GRA levies from the stored subtotal and keeps amount paid', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'paid',
      subtotal: 100,
      totalAmount: 100,
      amountPaid: 100,
      includeTax: true,
      currentlyIncludesTax: false,
      dueDate: '2026-10-20',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: plain,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.amountPaid).toBe(100)
    expect(result.taxes.subtotal).toBe(100)
    expect(result.taxes.vat).toBe(15)
    expect(result.taxes.total).toBe(121)
    expect(result.paymentStatus).toBe('partial')
    expect(result.paidAt).toBe('clear')
  })

  it('removes GRA levies and leaves extra collected as credit', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'paid',
      subtotal: 100,
      totalAmount: 121,
      amountPaid: 121,
      includeTax: false,
      currentlyIncludesTax: true,
      dueDate: '2026-10-20',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: {
        subtotal: 100,
        nhil: 2.5,
        getfund: 2.5,
        covid: 0,
        vat: 15,
        elevy: 0,
        tourism: 1,
        total: 121,
      },
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.amountPaid).toBe(121)
    expect(result.taxes.total).toBe(100)
    expect(result.taxes.vat).toBe(0)
    expect(result.paymentStatus).toBe('paid')
  })

  it('leaves tax lines alone when the checkbox does not change', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'pending',
      subtotal: 100,
      totalAmount: 100,
      amountPaid: 0,
      includeTax: false,
      currentlyIncludesTax: false,
      dueDate: '2026-10-20',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: plain,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.taxes.total).toBe(100)
    expect(result.amountPaid).toBe(0)
    expect(result.paymentStatus).toBe('pending')
  })

  it('clears overdue when the due date moves forward', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'overdue',
      subtotal: 100,
      totalAmount: 100,
      amountPaid: 0,
      includeTax: false,
      currentlyIncludesTax: false,
      dueDate: '2026-10-20',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: plain,
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.paymentStatus).toBe('pending')
    expect(result.amountPaid).toBe(0)
  })

  it('rejects a due date that is not a real day', () => {
    const result = planInvoiceCorrection({
      paymentStatus: 'pending',
      subtotal: 100,
      totalAmount: 100,
      amountPaid: 0,
      includeTax: false,
      currentlyIncludesTax: false,
      dueDate: '2026-02-31',
      today: '2026-10-14',
      vatMode: 'exclusive',
      rates,
      vatBase: 'stay',
      existingTaxes: plain,
    })
    expect(result.ok).toBe(false)
  })
})
