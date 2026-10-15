import type { SupabaseClient } from '@supabase/supabase-js'
import type { PaymentMethod } from '@/types'

const ONLINE_PROVIDERS = new Set(['paystack', 'hubtel'])

export type DeskPaymentMethodRecord = {
  id: string
  provider: string
  status: string
  completedAt: string | null
  createdAt: string | null
  invoiceId: string | null
  reservationId: string | null
  metadata: Record<string, unknown> | null
}

export type DeskPaymentMethodPlan =
  | { ok: false; error: string }
  | {
      ok: true
      changed: boolean
      previousMethod: string | null
      metadata: Record<string, unknown>
      syncInvoiceId: string | null
      syncReservationId: string | null
    }

function stamp(row: DeskPaymentMethodRecord): string {
  return row.completedAt ?? row.createdAt ?? ''
}

function isLatest(target: DeskPaymentMethodRecord, rows: DeskPaymentMethodRecord[]): boolean {
  const successful = rows.filter((row) => row.status === 'success')
  if (successful.length === 0) return false
  const newest = [...successful].sort((a, b) => {
    const byTime = stamp(b).localeCompare(stamp(a))
    if (byTime !== 0) return byTime
    return b.id.localeCompare(a.id)
  })[0]
  return newest?.id === target.id
}

export function planDeskPaymentMethodCorrection(input: {
  targetId: string
  nextMethod: PaymentMethod
  records: DeskPaymentMethodRecord[]
}): DeskPaymentMethodPlan {
  const target = input.records.find((row) => row.id === input.targetId)
  if (!target) return { ok: false, error: 'Payment not found.' }
  if (target.status !== 'success') {
    return { ok: false, error: 'Only a completed payment can change method.' }
  }
  if (ONLINE_PROVIDERS.has(target.provider)) {
    return { ok: false, error: 'Online payments keep the method from the payment provider.' }
  }
  if (target.provider !== 'manual') {
    return { ok: false, error: 'Only a front-desk payment can change method.' }
  }

  const previous =
    typeof target.metadata?.paymentMethod === 'string' ? target.metadata.paymentMethod : null
  const metadata = { ...(target.metadata ?? {}), paymentMethod: input.nextMethod }
  const sameInvoice = target.invoiceId
    ? input.records.filter((row) => row.invoiceId === target.invoiceId)
    : []
  const sameStay = target.reservationId
    ? input.records.filter((row) => row.reservationId === target.reservationId)
    : []
  const syncInvoiceId = target.invoiceId && isLatest(target, sameInvoice) ? target.invoiceId : null
  const syncReservationId =
    target.reservationId && isLatest(target, sameStay) ? target.reservationId : null

  return {
    ok: true,
    changed: previous !== input.nextMethod,
    previousMethod: previous,
    metadata,
    syncInvoiceId,
    syncReservationId,
  }
}

export async function correctDeskPaymentMethod(
  admin: SupabaseClient,
  input: {
    hotelId: string
    paymentRecordId: string
    paymentMethod: PaymentMethod
  },
): Promise<DeskPaymentMethodPlan & { invoiceId?: string | null; reservationId?: string | null }> {
  const { data: row, error } = await admin
    .from('payment_records')
    .select(
      'id, provider, status, completed_at, created_at, invoice_id, reservation_id, metadata, hotel_id',
    )
    .eq('id', input.paymentRecordId)
    .eq('hotel_id', input.hotelId)
    .maybeSingle()

  if (error || !row) return { ok: false, error: 'Payment not found.' }

  const invoiceId = row.invoice_id as string | null
  const reservationId = row.reservation_id as string | null

  let siblingQuery = admin
    .from('payment_records')
    .select('id, provider, status, completed_at, created_at, invoice_id, reservation_id, metadata')
    .eq('hotel_id', input.hotelId)
    .eq('status', 'success')

  if (invoiceId && reservationId) {
    siblingQuery = siblingQuery.or(`invoice_id.eq.${invoiceId},reservation_id.eq.${reservationId}`)
  } else if (invoiceId) {
    siblingQuery = siblingQuery.eq('invoice_id', invoiceId)
  } else if (reservationId) {
    siblingQuery = siblingQuery.eq('reservation_id', reservationId)
  } else {
    siblingQuery = siblingQuery.eq('id', row.id)
  }

  const { data: siblings, error: siblingError } = await siblingQuery
  if (siblingError) return { ok: false, error: siblingError.message }

  const records: DeskPaymentMethodRecord[] = (siblings ?? []).map((item) => ({
    id: item.id,
    provider: item.provider,
    status: item.status,
    completedAt: item.completed_at,
    createdAt: item.created_at,
    invoiceId: item.invoice_id,
    reservationId: item.reservation_id,
    metadata: (item.metadata as Record<string, unknown> | null) ?? null,
  }))
  if (!records.some((item) => item.id === row.id)) {
    records.push({
      id: row.id,
      provider: row.provider,
      status: row.status,
      completedAt: row.completed_at,
      createdAt: row.created_at,
      invoiceId,
      reservationId,
      metadata: (row.metadata as Record<string, unknown> | null) ?? null,
    })
  }

  const plan = planDeskPaymentMethodCorrection({
    targetId: row.id,
    nextMethod: input.paymentMethod,
    records,
  })
  if (!plan.ok) return plan

  if (plan.changed) {
    const { error: updateError } = await admin
      .from('payment_records')
      .update({ metadata: plan.metadata })
      .eq('id', row.id)
      .eq('hotel_id', input.hotelId)

    if (updateError) return { ok: false, error: updateError.message }
  }

  if (plan.syncInvoiceId) {
    const { error: invoiceError } = await admin
      .from('invoices')
      .update({ payment_method: input.paymentMethod })
      .eq('id', plan.syncInvoiceId)
      .eq('hotel_id', input.hotelId)
    if (invoiceError) return { ok: false, error: invoiceError.message }
  }

  if (plan.syncReservationId) {
    const { error: reservationError } = await admin
      .from('reservations')
      .update({ payment_method: input.paymentMethod })
      .eq('id', plan.syncReservationId)
      .eq('hotel_id', input.hotelId)
    if (reservationError) return { ok: false, error: reservationError.message }
  }

  return { ...plan, invoiceId, reservationId }
}
