import type { PaymentStatus } from '@/types'
import { canCreateManualInvoice } from '@/lib/auth/tenant-access'
import {
  computeInvoiceTaxesWithOption,
  type HotelTaxRates,
  type InvoiceTaxes,
  type VatBase,
  type VatMode,
} from '@/lib/tax'
import { deriveInvoicePaymentStatus } from '@/lib/billing/invoice-payments'

/** Same gate as creating a manual invoice: owner and manager. */
export function canCorrectInvoiceDetails(
  role: string | null | undefined,
): boolean {
  return canCreateManualInvoice(role)
}

export type InvoiceCorrectionPlan =
  | { ok: false; error: string }
  | {
      ok: true
      amountPaid: number
      taxes: InvoiceTaxes
      paymentStatus: PaymentStatus
      paidAt: 'keep' | 'set' | 'clear'
    }

/**
 * Recompute GRA lines only when the include-tax flag changes.
 * Amount already collected is returned unchanged.
 */
export function planInvoiceCorrection(input: {
  paymentStatus: PaymentStatus | string | null
  subtotal: number
  totalAmount: number
  amountPaid: number
  includeTax: boolean
  currentlyIncludesTax: boolean
  dueDate: string
  today: string
  vatMode: VatMode
  rates: HotelTaxRates
  vatBase: VatBase
  existingTaxes: InvoiceTaxes
}): InvoiceCorrectionPlan {
  if (input.paymentStatus === 'refunded') {
    return { ok: false, error: 'Refunded invoices cannot be edited.' }
  }
  if (!isCalendarDate(input.dueDate)) {
    return { ok: false, error: 'Enter a due date.' }
  }

  const amountPaid = Math.max(0, Math.round(Number(input.amountPaid) * 100) / 100)
  const taxes = input.includeTax === input.currentlyIncludesTax
    ? {
        ...input.existingTaxes,
        subtotal: roundMoney(input.subtotal),
        total: roundMoney(input.totalAmount),
      }
    : computeInvoiceTaxesWithOption(
        input.subtotal,
        input.vatMode,
        input.includeTax,
        input.rates,
        input.vatBase,
      )

  const previous = (input.paymentStatus ?? 'pending') as PaymentStatus
  const paymentStatus = alignStatusWithDueDate(
    deriveInvoicePaymentStatus(taxes.total, amountPaid, previous),
    amountPaid,
    input.dueDate,
    input.today,
  )
  let paidAt: 'keep' | 'set' | 'clear' = 'keep'
  if (paymentStatus === 'paid' && previous !== 'paid') paidAt = 'set'
  if (paymentStatus !== 'paid' && previous === 'paid') paidAt = 'clear'

  return { ok: true, amountPaid, taxes, paymentStatus, paidAt }
}

function roundMoney(value: number): number {
  return Math.round(Number(value) * 100) / 100
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

/** A later due date clears a stored overdue flag. A past due date marks an open bill overdue. */
function alignStatusWithDueDate(
  status: PaymentStatus,
  amountPaid: number,
  dueDate: string,
  today: string,
): PaymentStatus {
  if (status === 'paid' || status === 'refunded') return status
  const past = dueDate < today
  if (past && (status === 'pending' || status === 'partial')) return 'overdue'
  if (!past && status === 'overdue') {
    return amountPaid > 0.009 ? 'partial' : 'pending'
  }
  return status
}
