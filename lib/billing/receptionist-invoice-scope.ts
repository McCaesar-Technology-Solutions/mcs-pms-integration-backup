/**
 * Receptionists may see only the most recently issued invoice for their hotel.
 * Owners and managers keep the full invoice list.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'

export function pickLatestIssuedInvoice<T extends { id: string; issued_at: string | null }>(
  rows: readonly T[],
): T | null {
  if (rows.length === 0) return null
  return [...rows].sort((a, b) => {
    const issuedA = a.issued_at ?? ''
    const issuedB = b.issued_at ?? ''
    if (issuedA !== issuedB) return issuedB.localeCompare(issuedA)
    return b.id.localeCompare(a.id)
  })[0]!
}

export function limitInvoicesForReceptionist<T extends { id: string }>(
  role: string | null | undefined,
  rows: readonly T[],
  latestInvoiceId: string | null,
): T[] {
  if (role !== 'receptionist') return [...rows]
  if (!latestInvoiceId) return []
  return rows.filter((row) => row.id === latestInvoiceId)
}

export async function receptionistMayReadInvoice(
  client: SupabaseClient<Database>,
  hotelId: string,
  role: string | null | undefined,
  invoiceId: string,
): Promise<boolean> {
  if (role !== 'receptionist') return true
  const latestId = await latestHotelInvoiceId(client, hotelId)
  return latestId === invoiceId
}

export async function latestHotelInvoiceId(
  client: SupabaseClient<Database>,
  hotelId: string,
): Promise<string | null> {
  const { data } = await client
    .from('invoices')
    .select('id')
    .eq('hotel_id', hotelId)
    .order('issued_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data?.id ?? null
}
