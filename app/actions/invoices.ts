'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { requireVerifiedStaff } from '@/lib/auth/staff-session'
import {
  canApplyGuestDiscount,
  canCreateManualInvoice,
  canIssueStayInvoice,
  canIssueUnpaidStayInvoice,
  canRecordInvoicePayment,
  canRefundInvoice,
  canVoidMistakenInvoicePayment,
} from '@/lib/auth/tenant-access'
import { createAdminClient } from '@/lib/supabase/admin'
import { allocateInvoiceNumber } from '@/lib/invoices/numbering'
import {
  computeInvoiceTaxesWithOption,
  invoiceHasTaxBreakdown,
  parseTaxSnapshot,
  PAYMENT_METHOD_LABELS,
  resolveInvoiceTaxRates,
  taxSnapshotFromRates,
} from '@/lib/tax'
import { resolveInvoiceTaxId } from '@/lib/billing/ghana-card'
import {
  latestHotelInvoiceId,
  receptionistMayReadInvoice,
} from '@/lib/billing/receptionist-invoice-scope'
import { getHotelTaxConfig, getHotelCheckInPaymentPolicy } from '@/lib/data/settings'
import {
  getStayPaymentHistory,
  type StayPaymentHistoryRow,
} from '@/lib/data/stay-payment-history'
import {
  invoiceBalanceDue,
} from '@/lib/billing/invoice-payments'
import { applyInvoicePaymentRecord } from '@/lib/billing/apply-payment'
import {
  createOrRefreshStayInvoice,
  splitStayInvoicesFromHistory,
} from '@/lib/billing/build-stay-invoice'
import { loadStayHistoryDateEvents } from '@/lib/billing/load-stay-history-events'
import {
  reconstructStaySlicesFromHistory,
  stayInvoicesNeedHistorySplit,
  type StayHistorySlice,
} from '@/lib/billing/stay-history-split'
import {
  billingPeriodLabel,
  coverStayInvoicePeriods,
  summarizeStayInvoices,
  visibleStayInvoices,
} from '@/lib/billing/stay-periods'
import { resolveBillToName } from '@/lib/billing/bill-to'
import {
  canCorrectInvoiceDetails,
  planInvoiceCorrection,
} from '@/lib/billing/invoice-correction'
import { computeDiscountAmount, normalizeDiscountType } from '@/lib/billing/discount'
import { syncReservationPaymentFromInvoice } from '@/lib/billing/reservation-payment'
import { applyStayPayment, applyStayPaymentWaterfall, findStayInvoicesForReservation } from '@/lib/billing/apply-stay-payment'
import {
  assertCheckInPaymentMet,
  formatCheckInPaymentPolicyLabel,
  isChannelPrepaidStay,
  requiredPaymentAtCheckIn,
} from '@/lib/billing/check-in-payment-policy'
import { AnnualBillingPeriodError, calculateStayTotal, type RateType } from '@/lib/pricing/stay-totals'
import { getRoomRates } from '@/lib/pricing/room-rates'
import { refundOnlineInvoicePayments } from '@/lib/payments/refund-online'
import { applyVoidMistakenDeskPayment } from '@/lib/billing/void-mistaken-payment'
import { correctDeskPaymentMethod } from '@/lib/billing/correct-payment-method'
import { writeAuditLog } from '@/lib/audit/log'
import { moneyAuditContext, putAmountChange } from '@/lib/audit/money'
import { requireAuditReason } from '@/lib/audit/reason'
import { formatGhs } from '@/lib/format/money'
import { formatInvoiceNumber } from '@/lib/invoices/numbering'
import { stayNights } from '@/lib/stays/helpers'
import { withInvoiceHotelContact } from '@/lib/export/invoice-hotel-contact'
import type { ExportHotelInfo, InvoiceExportRow } from '@/lib/export/types'
import type { PaymentMethod, PaymentStatus, StayInvoiceSummary } from '@/types'

export type InvoiceActionResult = { success: true } | { success: false; error: string }

export type IssueStayInvoiceResult =
  | {
      success: true
      invoiceId: string
      invoicePreview?: InvoiceExportRow
      created: boolean
      paymentStatus: PaymentStatus
    }
  | { success: false; error: string }

export type StaffInvoiceExportResult =
  | { success: true; data: { hotel: ExportHotelInfo; invoice: InvoiceExportRow } }
  | { success: false; error: string }

export type CollectStayPaymentResult =
  | (Extract<IssueStayInvoiceResult, { success: true }> & {
      amountApplied: number
      balanceDue: number
      requiredMinimum: number
    })
  | { success: false; error: string }

export type StayCollectContextResult =
  | {
      success: true
      data: {
        requiredMinimum: number
        balanceDue: number
        amountPaid: number
        invoiceTotal: number
        canWaiveMinimum: boolean
        policyLabel: string
        channelPrepaid: boolean
        minimumAlreadyMet: boolean
        periodCount: number
        stayTotal: number
        stayPaid: number
        stayBalance: number
        periodLabel: string | null
        stayInvoices: StayInvoiceSummary[]
        collectInvoiceId: string | null
      }
    }
  | { success: false; error: string }

export type StayHistorySplitPreviewResult =
  | {
      success: true
      data: {
        canSplit: boolean
        slices: StayHistorySlice[]
        reason: string | null
      }
    }
  | { success: false; error: string }

export type StayHistorySplitResult =
  | {
      success: true
      invoiceId: string
      createdCount: number
    }
  | { success: false; error: string }

export type StayPaymentHistoryResult =
  | { success: true; data: StayPaymentHistoryRow[] }
  | { success: false; error: string }

const VALID_PAYMENT_METHODS: PaymentMethod[] = [
  'mtn_momo',
  'telecel_cash',
  'airteltigo',
  'visa',
  'mastercard',
  'cash',
  'bank_transfer',
]

const createManualInvoiceSchema = z.object({
  guestName: z.string().min(2),
  guestId: z.string().uuid().optional(),
  description: z.string().max(200).optional(),
  subtotal: z.number().positive('Amount must be greater than zero'),
  paymentMethod: z.enum([
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'cash',
    'bank_transfer',
  ]),
  markAsPaid: z.boolean().default(false),
  includeTax: z.boolean().default(false),
  billToSameAsGuest: z.boolean().optional(),
  billToName: z.string().max(120).optional().or(z.literal('')),
})

const partialPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  paymentMethod: z.enum([
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'cash',
    'bank_transfer',
  ]),
  reference: z.string().max(120).optional(),
})

const refundSchema = z.object({
  invoiceId: z.string().uuid(),
  amount: z.coerce.number().positive().optional(),
  reason: z.string().max(200).optional(),
})

const voidMistakenPaymentSchema = z.object({
  invoiceId: z.string().uuid(),
  reason: z.string().max(200).optional(),
})

const correctPaymentMethodSchema = z.object({
  paymentRecordId: z.string().uuid(),
  paymentMethod: z.enum([
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'cash',
    'bank_transfer',
  ]),
})

const issueStayInvoiceSchema = z
  .object({
    reservationId: z.string().uuid(),
    paymentMethod: z.enum([
      'mtn_momo',
      'telecel_cash',
      'airteltigo',
      'visa',
      'mastercard',
      'cash',
      'bank_transfer',
    ]),
    markAsPaid: z.boolean().default(false),
    includeTax: z.boolean().default(false),
    billToSameAsGuest: z.boolean().optional(),
    billToName: z.string().max(120).optional().or(z.literal('')),
    discountType: z.enum(['none', 'percent', 'fixed']).optional(),
    discountValue: z.coerce.number().min(0).optional(),
    discountReason: z.string().max(200).optional().or(z.literal('')),
  })
  .superRefine((data, ctx) => {
    if (data.discountType === 'percent' && (data.discountValue ?? 0) > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Percent discount cannot exceed 100%.',
        path: ['discountValue'],
      })
    }
  })

const collectStayPaymentSchema = z.object({
  reservationId: z.string().uuid(),
  paymentMethod: z.enum([
    'mtn_momo',
    'telecel_cash',
    'airteltigo',
    'visa',
    'mastercard',
    'cash',
    'bank_transfer',
  ]),
  includeTax: z.boolean().default(false),
  paymentAmount: z.coerce.number().min(0).optional(),
  payFullBalance: z.boolean().default(false),
  skipPayment: z.boolean().default(false),
  waiveMinimum: z.boolean().default(false),
  waiveReason: z.string().max(200).optional(),
})

async function requireOwnerBilling() {
  const result = await requireVerifiedStaff({ roles: ['owner'] })
  if (!result.ok) return null
  if (!result.profile.hotel_id) return null
  return result.profile
}

async function requireManualInvoiceStaff() {
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager'] })
  if (!result.ok) return null
  if (!result.profile.hotel_id) return null
  if (!canCreateManualInvoice(result.profile.role)) return null
  return result.profile
}

async function requirePaymentStaff() {
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  if (!result.ok) return null
  if (!result.profile.hotel_id) return null
  if (!canRecordInvoicePayment(result.profile.role)) return null
  return result.profile
}

function revalidateBilling() {
  revalidatePath('/owner/billing')
  revalidatePath('/owner/gra-reports')
  revalidatePath('/owner/dashboard')
  revalidatePath('/owner/reservations')
  revalidatePath('/manager/invoices')
  revalidatePath('/manager/reservations')
  revalidatePath('/receptionist/billing')
  revalidatePath('/receptionist/reservations')
}

async function requireInvoiceViewer() {
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  if (!result.ok) return null
  if (!result.profile.hotel_id) return null
  return result.profile
}

export async function getStaffInvoiceExport(invoiceId: string): Promise<StaffInvoiceExportResult> {
  const profile = await requireInvoiceViewer()
  if (!profile?.hotel_id) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  if (profile.role === 'receptionist') {
    const latestId = await latestHotelInvoiceId(admin, profile.hotel_id)
    if (latestId !== invoiceId) {
      return { success: false, error: 'Invoice not found.' }
    }
  }
  const { data: row } = await admin
    .from('invoices')
    .select(
      '*, hotels(name, address, city, region, vat_registration_number, vat_mode, notification_from_email, guest_portal_emergency_phone), reservations(check_in, check_out, rooms(number, room_categories(name)))',
    )
    .eq('id', invoiceId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!row) return { success: false, error: 'Invoice not found.' }

  const hotelRaw = row.hotels as {
    name: string
    address: string | null
    city: string | null
    region: string | null
    vat_registration_number: string | null
    vat_mode: 'exclusive' | 'inclusive' | null
    notification_from_email: string | null
    guest_portal_emergency_phone: string | null
  } | null

  let guestPhone: string | null = null
  if (row.guest_id) {
    const { data: guestRow } = await admin
      .from('guests')
      .select('phone')
      .eq('id', row.guest_id)
      .maybeSingle()
    guestPhone = guestRow?.phone?.trim() || null
  }

  const reservation = row.reservations as unknown as {
    check_in: string
    check_out: string
    rooms?: { number: string; room_categories?: { name: string } | null } | null
  } | null

  const checkIn = row.billing_period_start ?? reservation?.check_in ?? null
  const checkOut = row.billing_period_end ?? reservation?.check_out ?? null

  return {
    success: true,
    data: {
      hotel: withInvoiceHotelContact({
        name: hotelRaw?.name ?? 'Property',
        address: hotelRaw?.address ?? null,
        city: hotelRaw?.city ?? null,
        region: hotelRaw?.region ?? null,
        phone: hotelRaw?.guest_portal_emergency_phone ?? null,
        email: hotelRaw?.notification_from_email ?? null,
        vatRegistrationNumber: hotelRaw?.vat_registration_number ?? null,
        vatMode: hotelRaw?.vat_mode ?? 'exclusive',
      }),
      invoice: {
        invoiceNumber: formatInvoiceNumber({ invoice_number: row.invoice_number, id: row.id }),
        guestName: row.guest_name,
        billToName: row.bill_to_name ?? null,
        guestPhone,
        roomNumber: reservation?.rooms?.number ?? null,
        roomCategoryName:
          row.room_category_name?.trim() ||
          reservation?.rooms?.room_categories?.name?.trim() ||
          null,
        checkIn,
        checkOut,
        nights: checkIn && checkOut ? stayNights(checkIn, checkOut) : null,
        issuedAt: row.issued_at,
        subtotal: Number(row.subtotal),
        discountAmount: Number(row.discount_amount ?? 0),
        discountReason: row.discount_reason ?? null,
        nhil: Number(row.nhil_amount ?? 0),
        getfund: Number(row.getfund_amount ?? 0),
        covid: Number(row.covid_levy_amount ?? 0),
        vat: Number(row.vat_amount ?? 0),
        elevy: Number(row.elevy_amount ?? 0),
        tourism: Number(row.tourism_levy_amount ?? 0),
        taxSnapshot: parseTaxSnapshot(row.tax_snapshot),
        guestTaxId: row.guest_tax_id ?? null,
        total: Number(row.total_amount),
        amountPaid: Number(row.amount_paid ?? 0),
        paymentMethod: row.payment_method,
        paymentStatus: row.payment_status,
      },
    },
  }
}

function dueDateISO(daysFromNow: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysFromNow)
  return d.toISOString()
}

/** Reception sees a preview only for the hotel's latest invoice. */
async function invoicePreviewForStaff(
  hotelId: string,
  role: string,
  issued: { invoiceId: string; invoicePreview: InvoiceExportRow },
): Promise<{ invoiceId: string; invoicePreview?: InvoiceExportRow }> {
  if (role !== 'receptionist') return issued
  const latestId = await latestHotelInvoiceId(createAdminClient(), hotelId)
  if (!latestId) return { invoiceId: issued.invoiceId }
  if (latestId === issued.invoiceId) return issued
  const exported = await getStaffInvoiceExport(latestId)
  return {
    invoiceId: latestId,
    invoicePreview: exported.success ? exported.data.invoice : undefined,
  }
}

async function applyInvoicePayment(input: {
  invoiceId: string
  hotelId: string
  amount: number
  paymentMethod: PaymentMethod
  provider: 'manual'
  providerReference?: string
  actorId?: string
  actorName?: string
  actorRole?: string
  phase?: 'in_stay' | 'checkout'
}): Promise<InvoiceActionResult> {
  const admin = createAdminClient()
  const idempotencyKey =
    input.providerReference != null
      ? `${input.provider}:${input.providerReference}`
      : `${input.provider}:${input.invoiceId}:${Date.now()}:${input.amount}`

  const { data: invoice } = await admin
    .from('invoices')
    .select('guest_name, payment_status, reservation_id, amount_paid')
    .eq('id', input.invoiceId)
    .eq('hotel_id', input.hotelId)
    .maybeSingle()

  if (!invoice) return { success: false, error: 'Invoice not found.' }

  let result:
    | Awaited<ReturnType<typeof applyStayPayment>>
    | Awaited<ReturnType<typeof applyInvoicePaymentRecord>>

  if (invoice.reservation_id) {
    result = await applyStayPayment(admin, {
      hotelId: input.hotelId,
      invoiceId: input.invoiceId,
      reservationId: invoice.reservation_id,
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      provider: input.provider,
      providerReference: input.providerReference,
      idempotencyKey,
      metadata: { source: 'billing' },
      phase: input.phase ?? 'in_stay',
    })
  } else {
    result = await applyInvoicePaymentRecord(admin, {
      invoiceId: input.invoiceId,
      hotelId: input.hotelId,
      amount: input.amount,
      paymentMethod: input.paymentMethod,
      provider: input.provider,
      providerReference: input.providerReference,
      idempotencyKey,
      metadata: { source: 'billing' },
    })
  }

  if (!result.ok) return { success: false, error: result.error }

  if (input.actorId && invoice) {
    const paidBefore = Number(invoice.amount_paid ?? 0)
    const applied = result.amountApplied
    const details = moneyAuditContext({
      actorRole: input.actorRole,
      amount: applied,
      paymentMethod: input.paymentMethod,
      guestName: invoice.guest_name,
      reservationId: invoice.reservation_id,
      invoiceId: input.invoiceId,
    })
    putAmountChange(details, 'amount', paidBefore, paidBefore + applied)
    void writeAuditLog({
      hotelId: input.hotelId,
      actorId: input.actorId,
      actorName: input.actorName ?? 'Staff',
      entityType: 'invoice',
      entityId: input.invoiceId,
      action: 'payment',
      summary: `Payment ${formatGhs(applied)} (${input.paymentMethod}) on ${invoice.guest_name} invoice`,
      details,
    })
  }

  revalidateBilling()
  return { success: true }
}

export async function recordInvoicePayment(
  invoiceId: string,
  paymentMethod?: PaymentMethod,
): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  if (!(await receptionistMayReadInvoice(admin, profile.hotel_id, profile.role, invoiceId))) {
    return { success: false, error: 'Invoice not found.' }
  }
  const { data: invoice } = await admin
    .from('invoices')
    .select('id, total_amount, amount_paid, payment_status')
    .eq('id', invoiceId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!invoice) return { success: false, error: 'Invoice not found.' }

  const balance = invoiceBalanceDue(
    Number(invoice.total_amount ?? 0),
    Number(invoice.amount_paid ?? 0),
  )

  return applyInvoicePayment({
    invoiceId,
    hotelId: profile.hotel_id,
    amount: balance,
    paymentMethod: paymentMethod ?? 'cash',
    provider: 'manual',
    actorId: profile.id,
    actorName: profile.name,
    actorRole: profile.role,
  })
}

export async function recordPartialInvoicePayment(
  input: unknown,
): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = partialPaymentSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment.' }
  }

  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  if (
    !(await receptionistMayReadInvoice(
      createAdminClient(),
      profile.hotel_id,
      profile.role,
      parsed.data.invoiceId,
    ))
  ) {
    return { success: false, error: 'Invoice not found.' }
  }

  return applyInvoicePayment({
    invoiceId: parsed.data.invoiceId,
    hotelId: profile.hotel_id,
    amount: parsed.data.amount,
    paymentMethod: parsed.data.paymentMethod,
    provider: 'manual',
    actorId: profile.id,
    actorName: profile.name,
    actorRole: profile.role,
  })
}

export async function refundInvoicePayment(input: unknown): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = refundSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid refund.' }
  }

  const profile = await requireOwnerBilling()
  if (!profile?.hotel_id || !canRefundInvoice(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: invoice } = await admin
    .from('invoices')
    .select('id, guest_id, guest_name, reservation_id, total_amount, amount_paid, payment_status')
    .eq('id', parsed.data.invoiceId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!invoice) return { success: false, error: 'Invoice not found.' }

  const paid = Number(invoice.amount_paid ?? 0)
  if (paid <= 0 && invoice.payment_status !== 'paid') {
    return { success: false, error: 'No payment to refund on this invoice.' }
  }

  const refundAmount = parsed.data.amount ?? paid
  if (refundAmount <= 0 || refundAmount > paid + 0.01) {
    return { success: false, error: 'Refund amount exceeds amount paid.' }
  }

  // Refund to source via Paystack when online charges exist; fail closed if PSP refund fails.
  const online = await refundOnlineInvoicePayments(admin, {
    hotelId: profile.hotel_id,
    invoiceId: parsed.data.invoiceId,
    amountGhs: refundAmount,
    reason: parsed.data.reason,
  })
  if (!online.ok) {
    return { success: false, error: online.error }
  }

  const now = new Date().toISOString()
  const idempotencyKey = `refund:${parsed.data.invoiceId}:${randomUUID()}`

  await admin.from('payment_records').insert({
    hotel_id: profile.hotel_id,
    invoice_id: parsed.data.invoiceId,
    guest_id: invoice.guest_id,
    provider: online.refundedOnlineGhs > 0.009 ? 'paystack' : 'manual',
    provider_reference:
      online.references[0] ?? parsed.data.reason ?? 'Refund',
    amount: -refundAmount,
    currency: 'GHS',
    status: 'refunded',
    idempotency_key: idempotencyKey,
    completed_at: now,
    metadata: {
      reason: parsed.data.reason ?? null,
      refunded_online_ghs: online.refundedOnlineGhs,
      online_references: online.references,
    },
  })

  const newPaid = Math.max(0, Math.round((paid - refundAmount) * 100) / 100)
  const newStatus: 'refunded' | 'partial' | 'pending' =
    newPaid <= 0 ? 'refunded' : 'partial'

  const { error } = await admin
    .from('invoices')
    .update({
      amount_paid: newPaid,
      payment_status: newStatus,
      paid_at: null,
    })
    .eq('id', parsed.data.invoiceId)

  if (error) return { success: false, error: error.message }

  if (invoice.reservation_id) {
    await syncReservationPaymentFromInvoice(admin, invoice.reservation_id)
  }

  const refundDetails = moneyAuditContext({
    actorRole: profile.role,
    amount: refundAmount,
    guestName: invoice.guest_name,
    reservationId: invoice.reservation_id,
    invoiceId: parsed.data.invoiceId,
  })
  putAmountChange(refundDetails, 'amount', paid, newPaid)
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'invoice',
    entityId: parsed.data.invoiceId,
    action: 'refund',
    summary: `Refunded ${formatGhs(refundAmount)} on ${invoice.guest_name} invoice`,
    details: {
      ...refundDetails,
      reason: parsed.data.reason,
      refundedOnlineGhs: online.refundedOnlineGhs,
      onlineReferences: online.references,
    },
  })

  revalidateBilling()
  return { success: true }
}

export async function voidMistakenInvoicePayment(input: unknown): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = voidMistakenPaymentSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid void request.' }
  }

  const voidReason = requireAuditReason(parsed.data.reason, 'Add a short reason for the void.')
  if (!voidReason.ok) return { success: false, error: voidReason.error }

  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id || !canVoidMistakenInvoicePayment(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  if (
    !(await receptionistMayReadInvoice(
      admin,
      profile.hotel_id,
      profile.role,
      parsed.data.invoiceId,
    ))
  ) {
    return { success: false, error: 'Invoice not found.' }
  }
  const { data: invoice } = await admin
    .from('invoices')
    .select('guest_name, reservation_id')
    .eq('id', parsed.data.invoiceId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!invoice) return { success: false, error: 'Invoice not found.' }

  const result = await applyVoidMistakenDeskPayment(admin, {
    hotelId: profile.hotel_id,
    invoiceId: parsed.data.invoiceId,
    reason: parsed.data.reason,
  })

  if (!result.ok) return { success: false, error: result.error }

  const voided = result.voidedAmount
  const voidDetails = moneyAuditContext({
    actorRole: profile.role,
    amount: voided,
    guestName: invoice.guest_name,
    reservationId: invoice.reservation_id,
    invoiceId: parsed.data.invoiceId,
  })
  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'invoice',
    entityId: parsed.data.invoiceId,
    action: 'payment_voided',
    summary: `Voided ${formatGhs(voided)} desk payment on ${invoice.guest_name} invoice — ${voidReason.reason}`,
    details: {
      ...voidDetails,
      reason: voidReason.reason,
      voidedAmount: voided,
      remainingPaid: result.remainingPaid,
      paymentStatus: result.paymentStatus,
    },
  })

  revalidateBilling()
  return { success: true }
}

export async function updateDeskPaymentMethod(input: unknown): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = correctPaymentMethodSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment method.' }
  }

  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: peek } = await admin
    .from('payment_records')
    .select('invoice_id, reservation_id')
    .eq('id', parsed.data.paymentRecordId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!peek) return { success: false, error: 'Payment not found.' }
  if (peek.invoice_id) {
    if (
      !(await receptionistMayReadInvoice(
        admin,
        profile.hotel_id,
        profile.role,
        peek.invoice_id,
      ))
    ) {
      return { success: false, error: 'Payment not found.' }
    }
  } else if (profile.role === 'receptionist') {
    return { success: false, error: 'Payment not found.' }
  }

  const result = await correctDeskPaymentMethod(admin, {
    hotelId: profile.hotel_id,
    paymentRecordId: parsed.data.paymentRecordId,
    paymentMethod: parsed.data.paymentMethod,
  })
  if (!result.ok) return { success: false, error: result.error }
  if (!result.changed) return { success: true }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'payment',
    entityId: parsed.data.paymentRecordId,
    action: 'payment_method_corrected',
    summary: `Corrected desk payment method to ${PAYMENT_METHOD_LABELS[parsed.data.paymentMethod] ?? parsed.data.paymentMethod}`,
    details: {
      actorRole: profile.role,
      from: result.previousMethod,
      to: parsed.data.paymentMethod,
      invoiceId: result.syncInvoiceId,
      reservationId: result.syncReservationId,
    },
  })

  revalidateBilling()
  return { success: true }
}

export async function issueStayInvoice(input: unknown): Promise<IssueStayInvoiceResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = issueStayInvoiceSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const result = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  const hotelId = result.ok ? result.profile.hotel_id : null
  if (!result.ok || !hotelId || !canIssueStayInvoice(result.profile.role)) {
    return { success: false, error: result.ok ? 'Not authorized.' : (result.error ?? 'Not authorized.') }
  }
  const profile = result.profile

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select(
      'id, hotel_id, guest_id, guest_name, room_id, check_in, check_out, rate_type, nightly_rate, weekly_rate, monthly_rate, annual_rate, total_amount, amount_paid, payment_method, status, discount_type, discount_value, discount_amount, discount_reason',
    )
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  // Reception always leaves the invoice unpaid and collects in the desk dialog.
  // Forcing paid here skipped collection after stay extensions and partials.
  const markAsPaid = canIssueUnpaidStayInvoice(profile.role) ? parsed.data.markAsPaid : false

  // Pay-before-enter: allow invoice + collect on confirmed bookings before check-in.
  const issuable = [
    'confirmed',
    'pre_arrival',
    'provisional',
    'checked_in',
    'overstay',
    'checkout_in_progress',
  ]
  if (!issuable.includes(reservation.status ?? '')) {
    return {
      success: false,
      error: 'Issue invoices for upcoming or in-house stays only.',
    }
  }

  let stayReservation = reservation
  if (parsed.data.discountType !== undefined) {
    if (!canApplyGuestDiscount(profile.role)) {
      return { success: false, error: 'Only managers and owners can apply guest discounts.' }
    }
    const discountType = normalizeDiscountType(parsed.data.discountType)
    const discountValue = parsed.data.discountValue ?? 0
    let roomBase = Number(reservation.total_amount ?? 0)
    if (reservation.room_id) {
      const rateType = (reservation.rate_type ?? 'nightly') as RateType
      const roomRates = await getRoomRates(admin, reservation.room_id)
      try {
        roomBase = calculateStayTotal(
          rateType,
          reservation.check_in,
          reservation.check_out,
          reservation.nightly_rate != null
            ? Number(reservation.nightly_rate)
            : roomRates.nightlyRate,
          reservation.monthly_rate != null
            ? Number(reservation.monthly_rate)
            : roomRates.monthlyRate,
          reservation.weekly_rate != null
            ? Number(reservation.weekly_rate)
            : roomRates.weeklyRate,
          reservation.annual_rate != null
            ? Number(reservation.annual_rate)
            : roomRates.annualRate,
        )
      } catch (error) {
        if (error instanceof AnnualBillingPeriodError) {
          return { success: false, error: error.message }
        }
        throw error
      }
    }
    const discountAmount = computeDiscountAmount(roomBase, discountType, discountValue)
    const discountCheck =
      discountAmount > 0
        ? requireAuditReason(parsed.data.discountReason, 'Add a short reason for the discount.')
        : null
    if (discountCheck && !discountCheck.ok) return { success: false, error: discountCheck.error }
    const discountReason = discountCheck && discountCheck.ok ? discountCheck.reason : null

    const { error: discountError } = await admin
      .from('reservations')
      .update({
        discount_type: discountType,
        discount_value: discountValue,
        discount_amount: discountAmount,
        discount_reason: discountReason,
      })
      .eq('id', reservation.id)
      .eq('hotel_id', hotelId)

    if (discountError) {
      return { success: false, error: discountError.message }
    }

    stayReservation = {
      ...reservation,
      discount_type: discountType,
      discount_value: discountValue,
      discount_amount: discountAmount,
      discount_reason: discountReason,
    }
  }

  let guestPhone: string | null = null
  let roomNumber: string | null = null
  if (stayReservation.guest_id) {
    const { data: guestRow } = await admin
      .from('guests')
      .select('phone')
      .eq('id', stayReservation.guest_id)
      .maybeSingle()
    guestPhone = guestRow?.phone?.trim() ?? null
  }
  if (stayReservation.room_id) {
    const { data: roomRow } = await admin
      .from('rooms')
      .select('number')
      .eq('id', stayReservation.room_id)
      .maybeSingle()
    roomNumber = roomRow?.number ?? null
  }

  try {
    const issued = await createOrRefreshStayInvoice(admin, {
      reservation: stayReservation,
      paymentMethod: parsed.data.paymentMethod,
      markAsPaid,
      includeTax: parsed.data.includeTax,
      guestPhone,
      roomNumber,
      billToSameAsGuest: parsed.data.billToSameAsGuest,
      billToName: parsed.data.billToName,
    })

    const discountDetails = moneyAuditContext({
      actorRole: profile.role,
      guestName: stayReservation.guest_name,
      roomNumber,
      reservationId: stayReservation.id,
      invoiceId: issued.invoiceId,
      paymentMethod: parsed.data.paymentMethod,
    })
    if (issued.discountAmount > 0) {
      putAmountChange(discountDetails, 'discount', 0, issued.discountAmount)
      if (stayReservation.discount_reason) discountDetails.reason = stayReservation.discount_reason
    }
    void writeAuditLog({
      hotelId,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'invoice',
      entityId: issued.invoiceId,
      action: issued.created ? 'created' : 'updated',
      summary: `${issued.created ? 'Issued' : 'Refreshed'} stay invoice ${issued.invoiceNumber} for ${stayReservation.guest_name}${
        issued.discountAmount > 0
          ? ` (discount ${formatGhs(issued.discountAmount)}${
              stayReservation.discount_reason ? ` — ${stayReservation.discount_reason}` : ''
            })`
          : ''
      }${markAsPaid ? '' : ' (unpaid)'}`,
      details: discountDetails,
    })

    revalidateBilling()
    const visible = await invoicePreviewForStaff(hotelId, profile.role, issued)
    return {
      success: true,
      invoiceId: visible.invoiceId,
      invoicePreview: visible.invoicePreview,
      created: issued.created,
      paymentStatus: issued.paymentStatus,
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not issue invoice.',
    }
  }
}

function reservationNightlyRate(reservation: {
  nightly_rate: number | null
  total_amount: number | null
  check_in: string
  check_out: string
}): number {
  if (reservation.nightly_rate != null && Number(reservation.nightly_rate) > 0) {
    return Number(reservation.nightly_rate)
  }
  const nights = stayNights(reservation.check_in, reservation.check_out)
  const total = Number(reservation.total_amount ?? 0)
  return nights > 0 ? total / nights : total
}

export async function getStayCollectContext(
  reservationId: string,
): Promise<StayCollectContextResult> {
  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select(
      'id, hotel_id, check_in, check_out, nightly_rate, total_amount, amount_paid, payment_status, channel',
    )
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const { data: invoices } = await admin
    .from('invoices')
    .select(
      'id, invoice_number, total_amount, amount_paid, payment_status, billing_period_start, billing_period_end',
    )
    .eq('reservation_id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .order('billing_period_start', { ascending: true })

  const stayTotal = (invoices ?? []).reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0)
  const stayPaid = (invoices ?? []).reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0)
  const invoiceTotal = stayTotal > 0 ? stayTotal : Number(reservation.total_amount ?? 0)
  const amountPaid = stayTotal > 0 ? stayPaid : Number(reservation.amount_paid ?? 0)
  const summarizedStay = summarizeStayInvoices(
    invoices ?? [],
    reservation.check_in,
    reservation.check_out,
  )
  const periods = coverStayInvoicePeriods(
    invoices ?? [],
    reservation.check_in,
    reservation.check_out,
  )
  const activePeriods = periods.filter((period) => period.nights > 0)
  const periodCount = activePeriods.length
  const collectItem = summarizedStay.items.find((item) => item.id === summarizedStay.collectInvoiceId)
  const periodLabel =
    periodCount > 1 && collectItem ? collectItem.label : periodCount > 1 ? billingPeriodLabel({
      ...(activePeriods[0] ?? periods[0]!),
      index: 1,
      count: periodCount,
    }) : null
  const policy = await getHotelCheckInPaymentPolicy(profile.hotel_id)
  const nights = stayNights(reservation.check_in, reservation.check_out)
  const nightlyRate = reservationNightlyRate(reservation)
  const requiredMinimum = requiredPaymentAtCheckIn({
    invoiceTotal,
    nights,
    nightlyRate,
    mode: policy.mode,
    value: policy.value,
  })
  const channelPrepaid = isChannelPrepaidStay({
    channel: reservation.channel,
    paymentStatus: reservation.payment_status,
    amountPaid,
    requiredMinimum,
  })
  const minimumAlreadyMet = assertCheckInPaymentMet({
    invoiceTotal,
    nights,
    nightlyRate,
    mode: policy.mode,
    value: policy.value,
    amountPaid,
    complimentary: invoiceTotal <= 0,
    channelPrepaid,
  }).ok

  const latestHotelInvoice =
    profile.role === 'receptionist' ? await latestHotelInvoiceId(admin, profile.hotel_id) : null
  const stayInvoices = visibleStayInvoices(summarizedStay.items).filter((item) =>
    profile.role === 'receptionist' ? item.id === latestHotelInvoice : true,
  )

  return {
    success: true,
    data: {
      requiredMinimum,
      balanceDue: invoiceBalanceDue(invoiceTotal, amountPaid),
      amountPaid,
      invoiceTotal,
      canWaiveMinimum: canIssueUnpaidStayInvoice(profile.role),
      policyLabel: formatCheckInPaymentPolicyLabel(policy),
      channelPrepaid,
      minimumAlreadyMet,
      periodCount: profile.role === 'receptionist' ? stayInvoices.length : periodCount,
      stayTotal: profile.role === 'receptionist' ? (stayInvoices[0]?.total ?? 0) : invoiceTotal,
      stayPaid: profile.role === 'receptionist' ? (stayInvoices[0]?.amountPaid ?? 0) : amountPaid,
      stayBalance:
        profile.role === 'receptionist'
          ? (stayInvoices[0]?.balanceDue ?? 0)
          : invoiceBalanceDue(invoiceTotal, amountPaid),
      periodLabel: profile.role === 'receptionist' ? null : periodLabel,
      stayInvoices,
      collectInvoiceId:
        profile.role === 'receptionist'
          ? (stayInvoices[0]?.id ?? null)
          : summarizedStay.collectInvoiceId,
    },
  }
}

async function loadHistorySlicesForReservation(
  admin: ReturnType<typeof createAdminClient>,
  hotelId: string,
  reservationId: string,
  checkIn: string,
  checkOut: string,
) {
  const events = await loadStayHistoryDateEvents(admin, hotelId, reservationId)
  return reconstructStaySlicesFromHistory(checkIn, checkOut, events)
}

export async function getStayHistorySplitPreview(
  reservationId: string,
): Promise<StayHistorySplitPreviewResult> {
  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }
  if (!canIssueStayInvoice(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }
  if (profile.role === 'receptionist') {
    return { success: true, data: { canSplit: false, slices: [], reason: null } }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id, check_in, check_out, status')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const { data: invoices } = await admin
    .from('invoices')
    .select('billing_period_start, billing_period_end')
    .eq('reservation_id', reservationId)
    .eq('hotel_id', profile.hotel_id)

  const slices = await loadHistorySlicesForReservation(
    admin,
    profile.hotel_id,
    reservationId,
    reservation.check_in,
    reservation.check_out,
  )

  if (slices.length < 2) {
    return {
      success: true,
      data: {
        canSplit: false,
        slices,
        reason: 'No extension dates in stay history for this reservation.',
      },
    }
  }
  if (!invoices?.length) {
    return {
      success: true,
      data: {
        canSplit: false,
        slices,
        reason: 'Issue a stay invoice first, then split it from history.',
      },
    }
  }
  if (!stayInvoicesNeedHistorySplit(invoices, slices)) {
    return {
      success: true,
      data: {
        canSplit: false,
        slices,
        reason: 'This stay already has unique invoices.',
      },
    }
  }

  return { success: true, data: { canSplit: true, slices, reason: null } }
}

export async function splitStayInvoicesFromStayHistory(
  reservationId: string,
): Promise<StayHistorySplitResult> {
  const demoBlocked = demoWriteBlocked()
  if (demoBlocked) return demoBlocked
  const result = await requireVerifiedStaff({ roles: ['owner', 'manager', 'receptionist'] })
  const hotelId = result.ok ? result.profile.hotel_id : null
  if (!result.ok || !hotelId || !canIssueStayInvoice(result.profile.role)) {
    return { success: false, error: result.ok ? 'Not authorized.' : (result.error ?? 'Not authorized.') }
  }
  const profile = result.profile
  if (profile.role === 'receptionist') {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select(
      'id, hotel_id, guest_id, guest_name, room_id, check_in, check_out, rate_type, nightly_rate, weekly_rate, monthly_rate, annual_rate, total_amount, amount_paid, payment_method, status, discount_type, discount_value, discount_amount, discount_reason',
    )
    .eq('id', reservationId)
    .eq('hotel_id', hotelId)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  const blocked = ['cancelled', 'no_show']
  if (blocked.includes(reservation.status ?? '')) {
    return { success: false, error: 'Cannot split invoices on a cancelled or no-show stay.' }
  }

  const slices = await loadHistorySlicesForReservation(
    admin,
    hotelId,
    reservationId,
    reservation.check_in,
    reservation.check_out,
  )
  if (slices.length < 2) {
    return { success: false, error: 'No extension dates in stay history for this reservation.' }
  }

  const paymentMethod = (
    reservation.payment_method && VALID_PAYMENT_METHODS.includes(reservation.payment_method as PaymentMethod)
      ? reservation.payment_method
      : 'cash'
  ) as PaymentMethod

  let guestPhone: string | null = null
  let roomNumber: string | null = null
  if (reservation.guest_id) {
    const { data: guestRow } = await admin
      .from('guests')
      .select('phone')
      .eq('id', reservation.guest_id)
      .maybeSingle()
    guestPhone = guestRow?.phone?.trim() ?? null
  }
  if (reservation.room_id) {
    const { data: roomRow } = await admin
      .from('rooms')
      .select('number')
      .eq('id', reservation.room_id)
      .maybeSingle()
    roomNumber = roomRow?.number ?? null
  }

  try {
    const issued = await splitStayInvoicesFromHistory(admin, {
      reservation,
      slices,
      paymentMethod,
      guestPhone,
      roomNumber,
    })
    void writeAuditLog({
      hotelId,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'invoice',
      entityId: issued.invoiceId,
      action: 'updated',
      summary: `Split stay invoices from history for ${reservation.guest_name} (${slices.length} bills)`,
    })
    revalidateBilling()
    return {
      success: true,
      invoiceId: issued.collectInvoiceId,
      createdCount: Math.max(0, slices.length - 1),
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not split stay invoices from history.',
    }
  }
}

export async function getStayPaymentHistoryForStay(
  reservationId: string,
  invoiceId?: string,
): Promise<StayPaymentHistoryResult> {
  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id) return { success: false, error: 'Not authorized.' }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select('id')
    .eq('id', reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  if (profile.role === 'receptionist') {
    const latestId = await latestHotelInvoiceId(admin, profile.hotel_id)
    if (!latestId || (invoiceId && invoiceId !== latestId)) {
      return { success: false, error: 'Invoice not found.' }
    }
    const rows = await getStayPaymentHistory(admin, profile.hotel_id, { invoiceId: latestId })
    return { success: true, data: rows }
  }

  const rows = await getStayPaymentHistory(admin, profile.hotel_id, {
    reservationId,
    invoiceId,
  })
  return { success: true, data: rows }
}

export async function collectStayPayment(input: unknown): Promise<CollectStayPaymentResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = collectStayPaymentSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid payment.' }
  }

  const profile = await requirePaymentStaff()
  if (!profile?.hotel_id || !canRecordInvoicePayment(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: reservation } = await admin
    .from('reservations')
    .select(
      'id, hotel_id, guest_id, guest_name, room_id, check_in, check_out, rate_type, nightly_rate, weekly_rate, monthly_rate, annual_rate, total_amount, amount_paid, payment_method, payment_status, status, channel, discount_type, discount_value, discount_amount, discount_reason',
    )
    .eq('id', parsed.data.reservationId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (!reservation) return { success: false, error: 'Reservation not found.' }

  let guestPhone: string | null = null
  let roomNumber: string | null = null
  if (reservation.guest_id) {
    const { data: guestRow } = await admin
      .from('guests')
      .select('phone')
      .eq('id', reservation.guest_id)
      .maybeSingle()
    guestPhone = guestRow?.phone?.trim() ?? null
  }
  if (reservation.room_id) {
    const { data: roomRow } = await admin
      .from('rooms')
      .select('number')
      .eq('id', reservation.room_id)
      .maybeSingle()
    roomNumber = roomRow?.number ?? null
  }

  const policy = await getHotelCheckInPaymentPolicy(profile.hotel_id)
  const canWaive = canIssueUnpaidStayInvoice(profile.role)

  if (parsed.data.waiveMinimum && !canWaive) {
    return { success: false, error: 'Only managers and owners can waive the check-in minimum.' }
  }

  const waiveReason = parsed.data.waiveMinimum
    ? requireAuditReason(parsed.data.waiveReason, 'Add a short reason for waiving the check-in minimum.')
    : null
  if (waiveReason && !waiveReason.ok) return { success: false, error: waiveReason.error }

  if (parsed.data.skipPayment && !canWaive && !parsed.data.waiveMinimum) {
    return {
      success: false,
      error: 'Reception must collect at least the check-in minimum before the guest enters.',
    }
  }

  let issued: Awaited<ReturnType<typeof createOrRefreshStayInvoice>>
  try {
    issued = await createOrRefreshStayInvoice(admin, {
      reservation,
      paymentMethod: parsed.data.paymentMethod,
      markAsPaid: false,
      includeTax: parsed.data.includeTax,
      guestPhone,
      roomNumber,
    })
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Could not update stay bills.',
    }
  }

  const invoiceTotal = issued.stayTotals?.total ?? issued.taxes.total
  let amountPaid = issued.stayTotals?.paid ?? issued.amountPaid
  const nights = stayNights(reservation.check_in, reservation.check_out)
  const nightlyRate = reservationNightlyRate(reservation)
  const requiredMinimum = requiredPaymentAtCheckIn({
    invoiceTotal,
    nights,
    nightlyRate,
    mode: policy.mode,
    value: policy.value,
  })

  const evaluatePayment = () => {
    const channelPrepaid = isChannelPrepaidStay({
      channel: reservation.channel,
      paymentStatus: reservation.payment_status,
      amountPaid,
      requiredMinimum,
    })
    return assertCheckInPaymentMet({
      invoiceTotal,
      nights,
      nightlyRate,
      mode: policy.mode,
      value: policy.value,
      amountPaid,
      complimentary: invoiceTotal <= 0,
      channelPrepaid,
      managerOverride: parsed.data.waiveMinimum && canWaive,
    })
  }

  if (parsed.data.skipPayment) {
    const check = evaluatePayment()
    if (!check.ok) {
      return { success: false, error: check.error }
    }

    void writeAuditLog({
      hotelId: profile.hotel_id,
      actorId: profile.id,
      actorName: profile.name,
      entityType: 'invoice',
      entityId: issued.invoiceId,
      action: 'updated',
      summary: `Stay invoice ${issued.invoiceNumber} — continued without payment${
        parsed.data.waiveMinimum ? ' (minimum waived)' : ''
      }${waiveReason?.ok ? ` — ${waiveReason.reason}` : ''}`,
      details: {
        ...moneyAuditContext({
          actorRole: profile.role,
          guestName: reservation.guest_name,
          reservationId: reservation.id,
          invoiceId: issued.invoiceId,
        }),
        ...(waiveReason?.ok ? { reason: waiveReason.reason } : {}),
      },
    })

    revalidateBilling()
    const visible = await invoicePreviewForStaff(profile.hotel_id, profile.role, issued)
    return {
      success: true,
      invoiceId: visible.invoiceId,
      invoicePreview: visible.invoicePreview,
      created: issued.created,
      paymentStatus: issued.paymentStatus,
      amountApplied: 0,
      balanceDue: invoiceBalanceDue(invoiceTotal, amountPaid),
      requiredMinimum,
    }
  }

  const balanceDue = invoiceBalanceDue(invoiceTotal, amountPaid)
  const payAmount = parsed.data.payFullBalance
    ? balanceDue
    : Math.min(parsed.data.paymentAmount ?? 0, balanceDue)

  if (payAmount <= 0.009) {
    const check = evaluatePayment()
    if (!check.ok) {
      return {
        success: false,
        error:
          check.error ??
          'Enter a payment amount or collect the check-in minimum before the guest enters.',
      }
    }

    revalidateBilling()
    const visible = await invoicePreviewForStaff(profile.hotel_id, profile.role, issued)
    return {
      success: true,
      invoiceId: visible.invoiceId,
      invoicePreview: visible.invoicePreview,
      created: issued.created,
      paymentStatus: issued.paymentStatus,
      amountApplied: 0,
      balanceDue,
      requiredMinimum,
    }
  }

  const paymentResult = await applyStayPaymentWaterfall(admin, {
    hotelId: profile.hotel_id,
    reservationId: reservation.id,
    amount: payAmount,
    paymentMethod: parsed.data.paymentMethod,
    provider: 'manual',
    idempotencyKeyPrefix: `collect-stay:${reservation.id}:${randomUUID()}`,
    phase: 'check_in',
    metadata: { source: 'check_in_collect' },
  })

  if (!paymentResult.ok) {
    return { success: false, error: paymentResult.error }
  }

  const amountApplied = paymentResult.amountApplied
  const lastPaymentStatus = paymentResult.paymentStatus as PaymentStatus

  const invoicesAfter = await findStayInvoicesForReservation(admin, profile.hotel_id, reservation.id)
  amountPaid = invoicesAfter.reduce((sum, row) => sum + Number(row.amount_paid ?? 0), 0)

  const { data: updatedReservation } = await admin
    .from('reservations')
    .select('payment_status')
    .eq('id', reservation.id)
    .maybeSingle()

  const check = assertCheckInPaymentMet({
    invoiceTotal,
    nights,
    nightlyRate,
    mode: policy.mode,
    value: policy.value,
    amountPaid,
    complimentary: invoiceTotal <= 0,
    channelPrepaid: isChannelPrepaidStay({
      channel: reservation.channel,
      paymentStatus: updatedReservation?.payment_status ?? reservation.payment_status,
      amountPaid,
      requiredMinimum,
    }),
    managerOverride: parsed.data.waiveMinimum && canWaive,
  })
  if (!check.ok) {
    return { success: false, error: check.error }
  }

  const visible = await invoicePreviewForStaff(profile.hotel_id, profile.role, {
    invoiceId: issued.invoiceId,
    invoicePreview: issued.invoicePreview,
  })
  const invoicePreview = visible.invoicePreview

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'invoice',
    entityId: issued.invoiceId,
    action: 'updated',
    summary: `Collected ${formatGhs(amountApplied)} (${parsed.data.paymentMethod}) across stay invoices (${issued.invoiceNumber}) at check-in`,
    details: moneyAuditContext({
      actorRole: profile.role,
      amount: amountApplied,
      paymentMethod: parsed.data.paymentMethod,
      guestName: reservation.guest_name,
      reservationId: reservation.id,
      invoiceId: issued.invoiceId,
    }),
  })

  revalidateBilling()
  return {
    success: true,
    invoiceId: visible.invoiceId,
    invoicePreview,
    created: issued.created,
    paymentStatus: lastPaymentStatus,
    amountApplied,
    balanceDue: invoiceBalanceDue(invoiceTotal, amountPaid),
    requiredMinimum,
  }
}

export async function createManualInvoice(
  input: z.infer<typeof createManualInvoiceSchema>,
): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = createManualInvoiceSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const profile = await requireManualInvoiceStaff()
  if (!profile?.hotel_id || !canCreateManualInvoice(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { vatMode, rates } = await getHotelTaxConfig(profile.hotel_id)
  const taxes = computeInvoiceTaxesWithOption(
    parsed.data.subtotal,
    vatMode,
    parsed.data.includeTax,
    rates,
  )
  const now = new Date().toISOString()
  const paidNow = parsed.data.markAsPaid
  const invoiceNumber = await allocateInvoiceNumber(profile.hotel_id)

  const guestTaxId = resolveInvoiceTaxId(parsed.data.includeTax)
  const billTo = resolveBillToName({
    guestName: parsed.data.guestName,
    billToSameAsGuest: parsed.data.billToSameAsGuest,
    billToName: parsed.data.billToName,
  })
  if (!billTo.ok) {
    return { success: false, error: billTo.error }
  }

  const { error } = await admin.from('invoices').insert({
    hotel_id: profile.hotel_id,
    guest_id: parsed.data.guestId ?? null,
    guest_name: parsed.data.guestName.trim(),
    bill_to_name: billTo.value,
    invoice_number: invoiceNumber,
    subtotal: taxes.subtotal,
    nhil_amount: taxes.nhil,
    getfund_amount: taxes.getfund,
    covid_levy_amount: taxes.covid,
    vat_amount: taxes.vat,
    elevy_amount: taxes.elevy,
    tourism_levy_amount: taxes.tourism,
    tax_snapshot: taxSnapshotFromRates(rates),
    guest_tax_id: guestTaxId,
    total_amount: taxes.total,
    payment_method: parsed.data.paymentMethod,
    payment_status: paidNow ? 'paid' : 'pending',
    amount_paid: paidNow ? taxes.total : 0,
    issued_at: now,
    due_at: paidNow ? now : dueDateISO(7),
    paid_at: paidNow ? now : null,
  })

  if (error) return { success: false, error: error.message }

  revalidateBilling()
  return { success: true }
}

const updateInvoiceDetailsSchema = z.object({
  invoiceId: z.string().uuid(),
  guestName: z.string().trim().min(2, 'Enter the guest name.').max(120),
  billToSameAsGuest: z.boolean(),
  billToName: z.string().max(120).optional().or(z.literal('')),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a due date.'),
  includeTax: z.boolean(),
})

export async function updateInvoiceDetails(
  input: z.infer<typeof updateInvoiceDetailsSchema>,
): Promise<InvoiceActionResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const parsed = updateInvoiceDetailsSchema.safeParse(input)
  if (!parsed.success) {
    return { success: false, error: parsed.error.issues[0]?.message ?? 'Invalid input.' }
  }

  const profile = await requireManualInvoiceStaff()
  if (!profile?.hotel_id || !canCorrectInvoiceDetails(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const admin = createAdminClient()
  const { data: invoice, error: loadError } = await admin
    .from('invoices')
    .select(
      'id, hotel_id, reservation_id, guest_name, bill_to_name, subtotal, discount_amount, vat_amount, nhil_amount, getfund_amount, covid_levy_amount, elevy_amount, tourism_levy_amount, tax_snapshot, guest_tax_id, total_amount, amount_paid, payment_status, due_at',
    )
    .eq('id', parsed.data.invoiceId)
    .eq('hotel_id', profile.hotel_id)
    .maybeSingle()

  if (loadError || !invoice) {
    return { success: false, error: 'Invoice not found.' }
  }

  const billTo = resolveBillToName({
    guestName: parsed.data.guestName,
    billToSameAsGuest: parsed.data.billToSameAsGuest,
    billToName: parsed.data.billToName,
  })
  if (!billTo.ok) return { success: false, error: billTo.error }

  const currentlyIncludesTax = Boolean(
    invoice.guest_tax_id ||
      invoiceHasTaxBreakdown({
        nhil_amount: invoice.nhil_amount,
        getfund_amount: invoice.getfund_amount,
        covid_levy_amount: invoice.covid_levy_amount,
        vat_amount: invoice.vat_amount,
        elevy_amount: invoice.elevy_amount,
        tourism_levy_amount: invoice.tourism_levy_amount,
      }),
  )

  const { vatMode, rates: hotelRates } = await getHotelTaxConfig(profile.hotel_id)
  const resolved = resolveInvoiceTaxRates(invoice.tax_snapshot, hotelRates)
  const subtotal = Number(invoice.subtotal ?? 0)
  const plan = planInvoiceCorrection({
    paymentStatus: invoice.payment_status,
    subtotal,
    totalAmount: Number(invoice.total_amount ?? 0),
    amountPaid: Number(invoice.amount_paid ?? 0),
    includeTax: parsed.data.includeTax,
    currentlyIncludesTax,
    dueDate: parsed.data.dueDate,
    today: new Date().toISOString().slice(0, 10),
    vatMode,
    rates: resolved.rates,
    vatBase: resolved.vatBase,
    existingTaxes: {
      subtotal,
      nhil: Number(invoice.nhil_amount ?? 0),
      getfund: Number(invoice.getfund_amount ?? 0),
      covid: Number(invoice.covid_levy_amount ?? 0),
      vat: Number(invoice.vat_amount ?? 0),
      elevy: Number(invoice.elevy_amount ?? 0),
      tourism: Number(invoice.tourism_levy_amount ?? 0),
      total: Number(invoice.total_amount ?? 0),
    },
  })
  if (!plan.ok) return { success: false, error: plan.error }

  const now = new Date().toISOString()
  const taxChanged = parsed.data.includeTax !== currentlyIncludesTax
  const guestName = parsed.data.guestName.trim()
  const patch = {
    guest_name: guestName,
    bill_to_name: billTo.value,
    due_at: `${parsed.data.dueDate}T12:00:00.000Z`,
    payment_status: plan.paymentStatus,
    ...(plan.paidAt === 'keep' ? {} : { paid_at: plan.paidAt === 'set' ? now : null }),
    ...(taxChanged
      ? {
          subtotal: plan.taxes.subtotal,
          nhil_amount: plan.taxes.nhil,
          getfund_amount: plan.taxes.getfund,
          covid_levy_amount: plan.taxes.covid,
          vat_amount: plan.taxes.vat,
          elevy_amount: plan.taxes.elevy,
          tourism_levy_amount: plan.taxes.tourism,
          total_amount: plan.taxes.total,
          guest_tax_id: resolveInvoiceTaxId(parsed.data.includeTax),
          ...(!invoice.tax_snapshot ? { tax_snapshot: resolved.snapshot } : {}),
        }
      : {}),
  }

  const { error: updateError } = await admin
    .from('invoices')
    .update(patch)
    .eq('id', invoice.id)
    .eq('hotel_id', profile.hotel_id)
  if (updateError) return { success: false, error: updateError.message }

  if (
    invoice.reservation_id &&
    (taxChanged || plan.paymentStatus !== invoice.payment_status)
  ) {
    await syncReservationPaymentFromInvoice(admin, invoice.reservation_id)
  }

  const details = moneyAuditContext({
    actorRole: profile.role,
    guestName,
    invoiceId: invoice.id,
    reservationId: invoice.reservation_id,
    amount: plan.taxes.total,
  })
  details.includeTax = parsed.data.includeTax
  details.guestNameBefore = invoice.guest_name
  details.dueDate = parsed.data.dueDate
  putAmountChange(details, 'total', Number(invoice.total_amount ?? 0), plan.taxes.total)

  await writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'invoice',
    entityId: invoice.id,
    action: 'invoice_details_corrected',
    summary: `Corrected invoice for ${guestName}`,
    details,
  })

  revalidateBilling()
  return { success: true }
}
