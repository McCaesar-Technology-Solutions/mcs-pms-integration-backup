import { describe, expect, it } from 'vitest'
import {
  actionLabel,
  actorLine,
  auditAmountNumber,
  auditAmountText,
  auditEntityHref,
  auditReasonText,
  detailLines,
  inAuditDateRange,
  isInternalAuditFailure,
  isMoneyOrException,
  resolveActorRole,
} from '@/lib/audit/present'

const invoiceId = '11111111-1111-4111-8111-111111111111'
const reservationId = '22222222-2222-4222-8222-222222222222'

describe('activity log presentation', () => {
  it('names automatic rows from the stored actor, otherwise System', () => {
    expect(actorLine({ actorId: null, actorName: 'Airbnb sync', actorRole: null })).toBe(
      'Airbnb sync',
    )
    expect(actorLine({ actorId: null, actorName: null, actorRole: null })).toBe('System')
  })

  it('shows the current staff role beside the name', () => {
    expect(
      actorLine({ actorId: 'staff-1', actorName: 'Ama Frimpong', actorRole: 'receptionist' }),
    ).toBe('Ama Frimpong · Reception')
  })

  it('keeps the role from the moment of the action when it was stored', () => {
    expect(resolveActorRole(null, { actorRole: 'receptionist' })).toBe('receptionist')
    expect(resolveActorRole('manager', { actorRole: 'receptionist' })).toBe('receptionist')
    expect(resolveActorRole('manager', null)).toBe('manager')
  })

  it('shows a stored balance change and a legacy rate edit', () => {
    expect(
      detailLines({
        amount: 450,
        paymentMethod: 'cash',
        guestName: 'Kojo Mensah',
        amountBefore: 0,
        amountAfter: 450,
        reference: 'pay_ref_1',
      }),
    ).toEqual([
      'Amount: ₵450.00',
      'Method: cash',
      'Guest: Kojo Mensah',
      'Balance: ₵0.00 → ₵450.00',
    ])

    expect(
      detailLines({
        before: { nightlyRate: 600, total: 1200 },
        after: { nightlyRate: 500, total: 1000 },
      }),
    ).toEqual(['Nightly: ₵600.00 → ₵500.00', 'Total: ₵1,200.00 → ₵1,000.00'])
  })

  it('can omit the amount line when a CSV column already holds the number', () => {
    expect(auditAmountNumber({ amount: 450, voidedAmount: 10 })).toBe(450)
    expect(auditAmountNumber({ reason: 'note' })).toBeNull()
    expect(
      detailLines(
        {
          amount: 450,
          paymentMethod: 'cash',
          guestName: 'Kojo Mensah',
          amountBefore: 0,
          amountAfter: 450,
        },
        { omitMoney: true },
      ),
    ).toEqual(['Method: cash', 'Guest: Kojo Mensah', 'Balance: ₵0.00 → ₵450.00'])
  })

  it('prints money and reason, and skips provider references', () => {
    expect(
      detailLines({
        voidedAmount: 400,
        reason: 'Guest paid cash at the desk',
        reference: 'pay_ref_1',
        doorPin: '1234',
      }),
    ).toEqual(['Voided: ₵400.00', 'Reason: Guest paid cash at the desk'])
  })

  it('treats payments, waivers, rate edits, and guest exports as money and exceptions', () => {
    expect(
      isMoneyOrException({ entityType: 'invoice', action: 'payment_voided', summary: 'Voided' }),
    ).toBe(true)
    expect(
      isMoneyOrException({
        entityType: 'invoice',
        action: 'updated',
        summary: 'Stay invoice INV-1 — continued without payment (minimum waived)',
      }),
    ).toBe(true)
    expect(
      isMoneyOrException({
        entityType: 'room',
        action: 'updated',
        summary: 'Room 12: Nightly rate: ₵600 → ₵500',
      }),
    ).toBe(true)
    expect(
      isMoneyOrException({
        entityType: 'reservation',
        action: 'created',
        summary: 'Booking for Ama (discount ₵50.00 — repeat guest)',
      }),
    ).toBe(true)
    expect(isMoneyOrException({ entityType: 'guest', action: 'export', summary: 'Exported' })).toBe(
      true,
    )
    expect(
      isMoneyOrException({ entityType: 'reservation', action: 'checked_in', summary: 'Checked in' }),
    ).toBe(false)
  })

  it('hides internal failures from the owner view', () => {
    expect(isInternalAuditFailure('invoice_failed')).toBe(true)
    expect(isInternalAuditFailure('checked_in')).toBe(false)
  })

  it('keeps a date range inclusive and reads amount and reason for export', () => {
    expect(inAuditDateRange('2026-09-10T08:00:00.000Z', '2026-09-10', '2026-09-12')).toBe(true)
    expect(inAuditDateRange('2026-09-09T23:00:00.000Z', '2026-09-10', '2026-09-12')).toBe(false)
    expect(inAuditDateRange('2026-09-12T21:00:00.000Z', '2026-09-10', '')).toBe(true)
    expect(inAuditDateRange('not-a-date', '2026-09-10', '2026-09-12')).toBe(false)

    expect(auditAmountText({ voidedAmount: 400, amount: 10 })).toBe('₵10.00')
    expect(auditAmountText({ discountBefore: 0, discountAfter: 50 })).toBe('Discount: ₵0.00 → ₵50.00')
    expect(auditReasonText({ reason: '  Guest paid cash  ', note: 'ignored' })).toBe(
      'Guest paid cash',
    )
    expect(auditReasonText({ note: 'Hold until Monday' })).toBe('Hold until Monday')
  })

  it('links an invoice for the owner and a payment to the reservation for a manager', () => {
    expect(actionLabel('payment_voided')).toBe('Payment voided')
    expect(
      auditEntityHref(
        { entityType: 'invoice', entityId: invoiceId, details: null },
        'owner',
      ),
    ).toEqual({ href: `/owner/billing?open=${invoiceId}`, label: 'Open invoice' })
    expect(
      auditEntityHref(
        {
          entityType: 'payment',
          entityId: null,
          details: { reservationId },
        },
        'manager',
      ),
    ).toEqual({
      href: `/manager/reservations?open=${reservationId}`,
      label: 'Open reservation',
    })
  })
})
