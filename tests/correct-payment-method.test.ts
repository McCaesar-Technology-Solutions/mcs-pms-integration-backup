import { describe, expect, it } from 'vitest'
import { planDeskPaymentMethodCorrection } from '@/lib/billing/correct-payment-method'

const older = {
  id: 'pay-old',
  provider: 'manual',
  status: 'success',
  completedAt: '2026-10-01T10:00:00.000Z',
  createdAt: '2026-10-01T10:00:00.000Z',
  invoiceId: 'inv-1',
  reservationId: 'res-1',
  metadata: { paymentMethod: 'cash' },
}

const latest = {
  id: 'pay-new',
  provider: 'manual',
  status: 'success',
  completedAt: '2026-10-02T10:00:00.000Z',
  createdAt: '2026-10-02T10:00:00.000Z',
  invoiceId: 'inv-1',
  reservationId: 'res-1',
  metadata: { paymentMethod: 'cash' },
}

describe('planDeskPaymentMethodCorrection', () => {
  it('updates the ledger method and syncs invoice and reservation when the row is latest', () => {
    const plan = planDeskPaymentMethodCorrection({
      targetId: latest.id,
      nextMethod: 'mtn_momo',
      records: [older, latest],
    })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.changed).toBe(true)
    expect(plan.metadata.paymentMethod).toBe('mtn_momo')
    expect(plan.syncInvoiceId).toBe('inv-1')
    expect(plan.syncReservationId).toBe('res-1')
  })

  it('leaves the invoice method when an older desk payment is corrected', () => {
    const plan = planDeskPaymentMethodCorrection({
      targetId: older.id,
      nextMethod: 'visa',
      records: [older, latest],
    })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.syncInvoiceId).toBeNull()
    expect(plan.syncReservationId).toBeNull()
  })

  it('rejects an online payment', () => {
    const plan = planDeskPaymentMethodCorrection({
      targetId: 'pay-online',
      nextMethod: 'cash',
      records: [
        {
          ...latest,
          id: 'pay-online',
          provider: 'paystack',
          metadata: { paymentMethod: 'mtn_momo' },
        },
      ],
    })
    expect(plan.ok).toBe(false)
  })

  it('keeps the invoice in sync when the ledger method is already correct', () => {
    const plan = planDeskPaymentMethodCorrection({
      targetId: latest.id,
      nextMethod: 'cash',
      records: [latest],
    })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.changed).toBe(false)
    expect(plan.syncInvoiceId).toBe('inv-1')
    expect(plan.syncReservationId).toBe('res-1')
  })

  it('syncs only the invoice that owns an older bill when a later bill was paid', () => {
    const plan = planDeskPaymentMethodCorrection({
      targetId: older.id,
      nextMethod: 'visa',
      records: [
        older,
        { ...latest, invoiceId: 'inv-2' },
      ],
    })
    expect(plan.ok).toBe(true)
    if (!plan.ok) return
    expect(plan.syncInvoiceId).toBe('inv-1')
    expect(plan.syncReservationId).toBeNull()
  })
})
