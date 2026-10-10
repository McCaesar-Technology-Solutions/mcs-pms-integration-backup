import { createAdminClient } from '@/lib/supabase/admin'
import { addDaysISO, hotelLocalMinutes, hotelTodayISO, normalizeHotelTimezone } from '@/lib/hotel-time'
import { dispatchNotification } from '@/lib/notifications/dispatch'
import { runNotifyTask } from '@/lib/notifications/notify-task'

/** Noon the day before checkout, or 6:00 AM on checkout day. */
export type CheckoutNoticeLead = 'eve' | 'morning'

/**
 * Eve window is noon through midnight the day before checkout.
 * Morning window is 6:00 AM until noon on checkout day.
 */
export function checkoutNoticeLead(localMinutes: number): CheckoutNoticeLead | null {
  if (localMinutes >= 12 * 60) return 'eve'
  if (localMinutes >= 6 * 60) return 'morning'
  return null
}

export function checkoutNoticeDepartureDate(today: string, lead: CheckoutNoticeLead): string {
  return lead === 'eve' ? addDaysISO(today, 1) : today
}

export async function processCheckoutNotices(
  now = new Date(),
): Promise<{ sent: number; skipped: number }> {
  const admin = createAdminClient()
  let sent = 0
  let skipped = 0

  const { data: hotels } = await admin.from('hotels').select('id, timezone')

  for (const hotel of hotels ?? []) {
    const tz = normalizeHotelTimezone(hotel.timezone)
    const lead = checkoutNoticeLead(hotelLocalMinutes(tz, now))
    if (!lead) {
      skipped++
      continue
    }

    const today = hotelTodayISO(tz, now)
    const departure = checkoutNoticeDepartureDate(today, lead)
    const { data: rows } = await admin
      .from('reservations')
      .select('id, guest_id, guest_name, guests(phone), rooms(number)')
      .eq('hotel_id', hotel.id)
      .eq('status', 'checked_in')
      .eq('check_out', departure)

    for (const row of rows ?? []) {
      const guest = row.guests as { phone?: string | null } | null
      const room = row.rooms as { number?: string | null } | null
      const phone = guest?.phone?.trim() || null
      const roomNumber = room?.number ?? null

      runNotifyTask(
        dispatchNotification({
          event: 'checkout_approaching',
          hotelId: hotel.id,
          entityId: `${row.id}:${lead}`,
          payload: {
            guestName: row.guest_name,
            roomNumber,
            lead,
          },
        }),
        { templateKey: 'checkout_approaching', hotelId: hotel.id },
      )

      if (!phone) {
        skipped++
        continue
      }

      runNotifyTask(
        dispatchNotification({
          event: 'guest_checkout_notice',
          hotelId: hotel.id,
          entityId: `${row.id}:${lead}`,
          payload: {
            guestId: row.guest_id,
            phone,
            guestName: row.guest_name,
            roomNumber,
            lead,
          },
        }),
        { templateKey: 'guest_checkout_notice', hotelId: hotel.id },
      )
      sent++
    }
  }

  return { sent, skipped }
}
