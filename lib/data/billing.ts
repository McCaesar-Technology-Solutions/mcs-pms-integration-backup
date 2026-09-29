import { getProfile } from '@/lib/auth/get-profile'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { reconcileHotelBillingState } from '@/lib/billing/reconcile-hotel-billing'
import { stayNights } from '@/lib/stays/helpers'
import {
  latestHotelInvoiceId,
  pickLatestIssuedInvoice,
} from '@/lib/billing/receptionist-invoice-scope'
import { stayInvoiceDisplayDates, summarizeStayInvoices } from '@/lib/billing/stay-periods'
import { getDemoStaffRole } from '@/lib/demo/session'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoInvoicesData } from '@/lib/demo/page-data'
import type { DbInvoice } from '@/types'

export interface InvoiceWithRoom extends DbInvoice {
  roomNumber: string | null
  roomCategoryName: string | null
  checkIn: string | null
  checkOut: string | null
  nights: number | null
  guestPhone: string | null
  periodLabel: string | null
}

interface InvoiceQueryRow extends DbInvoice {
  reservations?: {
    check_in: string
    check_out: string
    rooms?: { number: string; room_categories?: { name: string } | null } | null
  } | null
}

import { clampLimit } from '@/lib/data/pagination'

export async function getInvoicesData(
  limit?: number,
  options?: { includeId?: string },
): Promise<InvoiceWithRoom[]> {
  {
    const demo = demoRead(() => getDemoInvoicesData(limit))
    if (isDemoHit(demo)) {
      if ((await getDemoStaffRole()) !== 'receptionist') return demo
      const latest = pickLatestIssuedInvoice(demo)
      return latest ? [latest] : []
    }
  }

  const profile = await getProfile()
  if (!profile?.hotel_id) return []

  const supabase = await createClient()
  await reconcileHotelBillingState(createAdminClient(), profile.hotel_id)

  const { data } = await supabase
    .from('invoices')
    .select('*, reservations(check_in, check_out, rooms(number, room_categories(name)))')
    .eq('hotel_id', profile.hotel_id)
    .order('issued_at', { ascending: false })
    .limit(clampLimit(limit))

  let rows = (data ?? []) as unknown as InvoiceQueryRow[]
  const includeId = options?.includeId
  if (
    profile.role !== 'receptionist' &&
    includeId &&
    !rows.some((row) => row.id === includeId)
  ) {
    const { data: extra } = await supabase
      .from('invoices')
      .select('*, reservations(check_in, check_out, rooms(number, room_categories(name)))')
      .eq('hotel_id', profile.hotel_id)
      .eq('id', includeId)
      .maybeSingle()
    if (extra) rows.unshift(extra as unknown as InvoiceQueryRow)
  }
  if (profile.role === 'receptionist') {
    const latestId = await latestHotelInvoiceId(supabase, profile.hotel_id)
    const inPage = latestId ? rows.find((row) => row.id === latestId) : undefined
    if (inPage) {
      rows = [inPage]
    } else if (latestId) {
      const { data: latestRow } = await supabase
        .from('invoices')
        .select('*, reservations(check_in, check_out, rooms(number, room_categories(name)))')
        .eq('hotel_id', profile.hotel_id)
        .eq('id', latestId)
        .maybeSingle()
      rows = latestRow ? [latestRow as unknown as InvoiceQueryRow] : []
    } else {
      rows = []
    }
  }
  const guestIds = [...new Set(rows.map((r) => r.guest_id).filter(Boolean))] as string[]
  const phoneByGuestId = new Map<string, string | null>()

  if (guestIds.length > 0) {
    const { data: guests } = await supabase.from('guests').select('id, phone').in('id', guestIds)
    for (const g of guests ?? []) {
      phoneByGuestId.set(g.id, g.phone?.trim() || null)
    }
  }

  const labelByInvoiceId = new Map<string, string>()
  const byReservation = new Map<string, InvoiceQueryRow[]>()
  for (const row of rows) {
    if (!row.reservation_id) continue
    const list = byReservation.get(row.reservation_id) ?? []
    list.push(row)
    byReservation.set(row.reservation_id, list)
  }
  for (const group of byReservation.values()) {
    const reservation = group[0]?.reservations
    const summarized = summarizeStayInvoices(
      group,
      reservation?.check_in ?? group[0]?.billing_period_start ?? '',
      reservation?.check_out ?? group[group.length - 1]?.billing_period_end ?? '',
    )
    for (const item of summarized.items) {
      labelByInvoiceId.set(item.id, item.label)
    }
  }

  return rows.map((row) => {
    const dates = stayInvoiceDisplayDates(row, row.reservations)
    const checkIn = dates.checkIn
    const checkOut = dates.checkOut
    return {
      ...row,
      roomNumber: row.reservations?.rooms?.number ?? null,
      roomCategoryName:
        row.room_category_name?.trim() ||
        row.reservations?.rooms?.room_categories?.name?.trim() ||
        null,
      checkIn,
      checkOut,
      nights: checkIn && checkOut ? stayNights(checkIn, checkOut) : null,
      guestPhone: row.guest_id ? (phoneByGuestId.get(row.guest_id) ?? null) : null,
      periodLabel: labelByInvoiceId.get(row.id) ?? null,
    }
  })
}
