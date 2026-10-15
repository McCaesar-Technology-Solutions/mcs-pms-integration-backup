import type { SupabaseClient } from '@supabase/supabase-js'
import { PAYMENT_METHOD_LABELS } from '@/lib/tax'
import type { PaymentMethod } from '@/types'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoStayPaymentHistory } from '@/lib/demo/page-data'

export type StayPaymentHistoryRow = {
  id: string
  amount: number
  provider: string
  providerReference: string | null
  invoiceId: string | null
  /** Display label. */
  paymentMethod: string | null
  /** Stored method code when it is one of the desk methods. */
  paymentMethodCode: PaymentMethod | null
  completedAt: string | null
  metadata: Record<string, unknown> | null
}

function paymentMethodCodeFromMetadata(metadata: unknown): PaymentMethod | null {
  if (!metadata || typeof metadata !== 'object') return null
  const method = (metadata as { paymentMethod?: string }).paymentMethod
  if (method && method in PAYMENT_METHOD_LABELS) return method as PaymentMethod
  return null
}

function paymentMethodFromMetadata(metadata: unknown): string | null {
  const method = paymentMethodCodeFromMetadata(metadata)
  return method ? PAYMENT_METHOD_LABELS[method] : null
}

export async function getStayPaymentHistory(
  admin: SupabaseClient,
  hotelId: string,
  filter: { reservationId?: string; invoiceId?: string },
): Promise<StayPaymentHistoryRow[]> {
  {
    const demo = demoRead(() => getDemoStayPaymentHistory(filter))
    if (isDemoHit(demo)) return demo
  }
  if (!filter.reservationId && !filter.invoiceId) return []

  let query = admin
    .from('payment_records')
    .select('id, amount, provider, provider_reference, completed_at, metadata, reservation_id, invoice_id')
    .eq('hotel_id', hotelId)
    .eq('status', 'success')
    .order('completed_at', { ascending: true })

  if (filter.reservationId && filter.invoiceId) {
    query = query.or(
      `reservation_id.eq.${filter.reservationId},invoice_id.eq.${filter.invoiceId}`,
    )
  } else if (filter.reservationId) {
    query = query.eq('reservation_id', filter.reservationId)
  } else if (filter.invoiceId) {
    query = query.eq('invoice_id', filter.invoiceId)
  }

  const { data } = await query
  return (data ?? []).map((row) => ({
    id: row.id,
    amount: Number(row.amount),
    provider: row.provider,
    providerReference: row.provider_reference,
    invoiceId: row.invoice_id,
    paymentMethod: paymentMethodFromMetadata(row.metadata),
    paymentMethodCode: paymentMethodCodeFromMetadata(row.metadata),
    completedAt: row.completed_at,
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  }))
}

export function sumSuccessfulPayments(rows: StayPaymentHistoryRow[]): number {
  return Math.round(rows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100
}
