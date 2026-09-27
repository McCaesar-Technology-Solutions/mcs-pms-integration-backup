import { dispatchNotification } from '@/lib/notifications/dispatch'
import { ensureGuestPortalSlug } from '@/lib/guest-portal'

export { buildGuestCheckedOutSms } from '@/lib/notifications/sms-format'

/** Guest checked in — portal link by SMS and email. */
export async function notifyGuestCheckedIn(input: {
  hotelId: string
  reservationId: string
  guestId: string | null
  phone: string | null
  guestName: string
  roomNumber: string | null
  checkOut: string
  portalToken: string
}): Promise<void> {
  await dispatchNotification({
    event: 'guest_checked_in',
    hotelId: input.hotelId,
    entityId: input.reservationId,
    payload: {
      guestId: input.guestId,
      phone: input.phone,
      guestName: input.guestName,
      roomNumber: input.roomNumber,
      checkOut: input.checkOut,
      portalToken: input.portalToken,
    },
  })
}

/** Future reservation confirmed — SMS and email when the guest has a contact. */
export async function notifyGuestReservationConfirmed(input: {
  hotelId: string
  reservationId: string
  guestId: string | null
  phone: string | null
  guestName: string
  roomNumber: string | null
  checkIn: string
  checkOut: string
}): Promise<void> {
  await dispatchNotification({
    event: 'reservation_confirmed',
    hotelId: input.hotelId,
    entityId: input.reservationId,
    payload: {
      guestId: input.guestId,
      phone: input.phone,
      guestName: input.guestName,
      roomNumber: input.roomNumber,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    },
  })
}

/** Guest checked out — thank-you, invoice summary, and follow/review link. */
export async function notifyGuestCheckedOut(input: {
  hotelId: string
  reservationId: string
  guestId: string | null
  phone: string | null
  guestName: string
  totalGhs: number
  paid: boolean
}): Promise<void> {
  let followPath: string | null = null
  try {
    const slug = await ensureGuestPortalSlug(input.hotelId)
    if (slug) followPath = `/follow/${slug}`
  } catch {
    followPath = null
  }

  await dispatchNotification({
    event: 'guest_checked_out',
    hotelId: input.hotelId,
    entityId: input.reservationId,
    payload: {
      guestId: input.guestId,
      phone: input.phone,
      guestName: input.guestName,
      totalGhs: input.totalGhs,
      paid: input.paid,
      followPath,
    },
  })
}

export async function loadGuestPhoneForReservation(
  reservationId: string,
): Promise<{ hotelId: string; phone: string; guestName: string } | null> {
  const { createAdminClient } = await import('@/lib/supabase/admin')
  const admin = createAdminClient()
  const { data } = await admin
    .from('reservations')
    .select('hotel_id, guest_name, guests(phone)')
    .eq('id', reservationId)
    .maybeSingle()

  if (!data) return null
  const guest = data.guests as { phone?: string | null } | null
  const phone = guest?.phone?.trim()
  if (!phone) return null

  return { hotelId: data.hotel_id, phone, guestName: data.guest_name }
}

/** Alert managers when a new reservation is created. */
export async function notifyManagersNewReservation(input: {
  hotelId: string
  reservationId: string
  guestName: string
  roomNumber: string | null
  checkIn: string
  checkOut: string
  channel: string
}): Promise<void> {
  await dispatchNotification({
    event: 'reservation_new_manager',
    hotelId: input.hotelId,
    entityId: input.reservationId,
    payload: {
      guestName: input.guestName,
      roomNumber: input.roomNumber,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
      channel: input.channel,
    },
  })
}

/** Guest reservation cancelled. */
export async function notifyGuestReservationCancelled(input: {
  hotelId: string
  reservationId: string
  guestId: string | null
  phone: string | null
  guestName: string
  checkIn: string
  checkOut: string
}): Promise<void> {
  await dispatchNotification({
    event: 'reservation_cancelled',
    hotelId: input.hotelId,
    entityId: input.reservationId,
    payload: {
      guestId: input.guestId,
      phone: input.phone,
      guestName: input.guestName,
      checkIn: input.checkIn,
      checkOut: input.checkOut,
    },
  })
}
