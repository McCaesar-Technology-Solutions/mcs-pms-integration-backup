import { createAdminClient } from '@/lib/supabase/admin'
import { hotelLocalMinutes, hotelTodayISO, normalizeHotelTimezone } from '@/lib/hotel-time'
import { dispatchNotification } from '@/lib/notifications/dispatch'
import { runNotifyTask } from '@/lib/notifications/notify-task'

/** Property checkout is 12:00 PM local. */
export const CHECKOUT_LOCAL_MINUTES = 12 * 60

export type CheckoutNoticeLead = 12 | 3

/**
 * Which reminder is due for a guest departing today.
 * 12-hour notice: midnight until 9:00 AM. 3-hour notice: 9:00 AM until 12:00 PM.
 */
export function checkoutNoticeLead(
  localMinutes: number,
  checkoutMinutes = CHECKOUT_LOCAL_MINUTES,
): CheckoutNoticeLead | null {
  const twelve = checkoutMinutes - 12 * 60
  const three = checkoutMinutes - 3 * 60
  if (twelve >= 0 && localMinutes >= twelve && localMinutes < three) return 12
  if (localMinutes >= three && localMinutes < checkoutMinutes) return 3
  return null
}

type Admin = ReturnType<typeof createAdminClient>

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
    const { data: rows } = await admin
      .from('reservations')
      .select('id, guest_id, guest_name, guests(phone), rooms(number)')
      .eq('hotel_id', hotel.id)
      .eq('status', 'checked_in')
      .eq('check_out', today)

    for (const row of rows ?? []) {
      const guest = row.guests as { phone?: string | null } | null
      const room = row.rooms as { number?: string | null } | null
      const phone = guest?.phone?.trim() || null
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
            roomNumber: room?.number ?? null,
            leadHours: lead,
          },
        }),
        { templateKey: 'guest_checkout_notice', hotelId: hotel.id },
      )
      sent++
    }
  }

  return { sent, skipped }
}
