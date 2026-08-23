import type { createAdminClient } from '@/lib/supabase/admin'
import {
  asStayHistoryIsoDate,
  parseStayHistoryAuditSummary,
  type StayHistoryDateEvent,
} from '@/lib/billing/stay-history-split'

type AdminClient = ReturnType<typeof createAdminClient>

function eventFromPayload(
  type: 'extend' | 'shorten',
  payload: unknown,
): StayHistoryDateEvent | null {
  if (!payload || typeof payload !== 'object') return null
  const row = payload as Record<string, unknown>
  const oldCheckOut = asStayHistoryIsoDate(row.old_check_out)
  const newCheckOut = asStayHistoryIsoDate(row.new_check_out)
  if (!oldCheckOut || !newCheckOut) return null
  return { type, oldCheckOut, newCheckOut }
}

export async function loadStayHistoryDateEvents(
  admin: AdminClient,
  hotelId: string,
  reservationId: string,
): Promise<StayHistoryDateEvent[]> {
  const { data: events } = await admin
    .from('reservation_events')
    .select('event_type, payload, created_at')
    .eq('hotel_id', hotelId)
    .eq('reservation_id', reservationId)
    .in('event_type', ['stay_extended', 'stay_shortened'])
    .order('created_at', { ascending: true })

  const fromEvents = (events ?? [])
    .map((row) =>
      eventFromPayload(row.event_type === 'stay_shortened' ? 'shorten' : 'extend', row.payload),
    )
    .filter((row): row is StayHistoryDateEvent => row !== null)

  if (fromEvents.length > 0) return fromEvents

  const { data: audits } = await admin
    .from('audit_log')
    .select('summary, created_at')
    .eq('hotel_id', hotelId)
    .eq('entity_type', 'reservation')
    .eq('entity_id', reservationId)
    .eq('action', 'extended')
    .order('created_at', { ascending: true })

  return (audits ?? [])
    .map((row) => parseStayHistoryAuditSummary(row.summary ?? ''))
    .filter((row): row is StayHistoryDateEvent => row !== null)
}
