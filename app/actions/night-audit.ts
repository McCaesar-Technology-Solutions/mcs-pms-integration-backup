'use server'

import { demoWriteBlocked } from '@/lib/demo/command'

import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { getVerifiedProfile } from '@/lib/auth/get-profile'
import { reconcileHotelBillingState } from '@/lib/billing/reconcile-hotel-billing'
import { writeAuditLog } from '@/lib/audit/log'
import { computeCloseMetrics } from '@/lib/audits/compute-close-metrics'
import { todayISO } from '@/lib/stays/helpers'
import { demoRead, isDemoHit } from '@/lib/demo/read'
import { getDemoRecentNightAudits } from '@/lib/demo/page-data'

export type NightAuditResult =
  | { success: true; data?: { id: string } }
  | { success: false; error: string }

export async function runNightAudit(notes?: string): Promise<NightAuditResult> {
  const blocked = demoWriteBlocked()
  if (blocked) return blocked
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !['owner', 'manager'].includes(profile.role)) {
    return { success: false, error: 'Not authorized.' }
  }

  const businessDate = todayISO()
  const supabase = await createClient()
  const admin = createAdminClient()

  await reconcileHotelBillingState(admin, profile.hotel_id)

  const { data: existing } = await supabase
    .from('night_audits')
    .select('id')
    .eq('hotel_id', profile.hotel_id)
    .eq('business_date', businessDate)
    .maybeSingle()

  if (existing) {
    return { success: false, error: 'Night audit already closed for today.' }
  }

  const metrics = await computeCloseMetrics(supabase, profile.hotel_id, businessDate, businessDate)

  const { data, error } = await supabase
    .from('night_audits')
    .insert({
      hotel_id: profile.hotel_id,
      business_date: businessDate,
      closed_by: profile.id,
      rooms_occupied: metrics.roomsOccupied,
      rooms_available: metrics.roomsAvailable,
      arrivals: metrics.arrivals,
      departures: metrics.departures,
      revenue_posted: metrics.revenuePosted,
      notes: notes?.trim() || null,
    })
    .select('id')
    .single()

  if (error) return { success: false, error: error.message }

  void writeAuditLog({
    hotelId: profile.hotel_id,
    actorId: profile.id,
    actorName: profile.name,
    entityType: 'hotel',
    entityId: profile.hotel_id,
    action: 'night_audit',
    summary: `Closed night audit for ${businessDate}`,
    details: {
      arrivals: metrics.arrivals,
      departures: metrics.departures,
      occupied: metrics.roomsOccupied,
      revenue: metrics.revenuePosted,
    },
  })

  revalidatePath('/owner/dashboard')
  revalidatePath('/manager/dashboard')
  return { success: true, data: { id: data.id } }
}

export async function getRecentNightAudits(limit = 30) {
  {
    const demo = demoRead(() => getDemoRecentNightAudits(limit))
    if (isDemoHit(demo)) return demo
  }
  const profile = await getVerifiedProfile()
  if (!profile?.hotel_id || !['owner', 'manager'].includes(profile.role)) return []

  const supabase = await createClient()
  const { data } = await supabase
    .from('night_audits')
    .select('*')
    .eq('hotel_id', profile.hotel_id)
    .order('business_date', { ascending: false })
    .limit(limit)

  return data ?? []
}
