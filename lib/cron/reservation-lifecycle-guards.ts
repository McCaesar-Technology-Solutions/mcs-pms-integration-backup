export const LATE_CHECKOUT_END_OF_DAY = '11:59 PM'

export interface ReservationEventRow {
  event_type: string
  created_at: string
  payload?: unknown
}

/** Skip no-show when guest is checked in on any other reservation at the hotel. */
export function guestInHouseOnOtherReservation(
  otherCheckedInGuestIds: string[],
  guestId: string | null,
): boolean {
  if (!guestId) return false
  return otherCheckedInGuestIds.includes(guestId)
}

/** Skip no-show when OTA sent cancellation in the last 2 hours. */
export function hasRecentOtaCancellation(
  events: ReservationEventRow[],
  now = new Date(),
): boolean {
  const cutoff = now.getTime() - 2 * 60 * 60 * 1000
  return events.some((e) => {
    if (!['ota_cancellation_received', 'channel_cancelled'].includes(e.event_type)) {
      return false
    }
    return new Date(e.created_at).getTime() >= cutoff
  })
}

export function hasLateCheckoutApproval(events: ReservationEventRow[]): boolean {
  return events.some((e) => e.event_type === 'late_checkout_approved')
}

function payloadApprovedUntil(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const value = (payload as { approvedUntil?: unknown }).approvedUntil
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Clock time on the departure day. Null when the text is not a time. */
export function lateCheckoutUntilMinutes(value: string | null | undefined): number | null {
  const raw = (value ?? '').trim()
  if (!raw) return null
  const ampm = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i)
  if (ampm) {
    let hours = Number(ampm[1])
    const minutes = Number(ampm[2])
    if (minutes > 59 || hours < 1 || hours > 12) return null
    const meridiem = ampm[3]!.toUpperCase()
    if (meridiem === 'PM' && hours < 12) hours += 12
    if (meridiem === 'AM' && hours === 12) hours = 0
    return hours * 60 + minutes
  }
  const h24 = raw.match(/^(\d{1,2}):(\d{2})$/)
  if (!h24) return null
  const hours = Number(h24[1])
  const minutes = Number(h24[2])
  if (hours > 23 || minutes > 59) return null
  return hours * 60 + minutes
}

/**
 * A late-checkout waiver covers the booked departure day until `approvedUntil`
 * (default 11:59 PM). It does not cover the next hotel day.
 */
export function lateCheckoutApprovalInForce(input: {
  events: ReservationEventRow[]
  departureDate: string
  today: string
  nowMinutes: number
}): boolean {
  if (input.today !== input.departureDate) return false
  for (const event of input.events) {
    if (event.event_type !== 'late_checkout_approved') continue
    const until =
      lateCheckoutUntilMinutes(payloadApprovedUntil(event.payload)) ??
      lateCheckoutUntilMinutes(LATE_CHECKOUT_END_OF_DAY)!
    if (input.nowMinutes < until) return true
  }
  return false
}

export function hasCheckoutInitiated(events: ReservationEventRow[]): boolean {
  return events.some((e) => e.event_type === 'checkout_initiated')
}

export function shouldMarkOverstay(input: {
  status: string
  departureDate: string
  today: string
  pastCheckoutTime: boolean
  events: ReservationEventRow[]
  /** Minutes from midnight in the property timezone. Defaults to noon so an end-of-day waiver still holds. */
  nowMinutes?: number
}): boolean {
  if (input.status !== 'checked_in') return false
  if (input.departureDate > input.today) return false
  const nowMinutes = input.nowMinutes ?? 12 * 60
  if (
    lateCheckoutApprovalInForce({
      events: input.events,
      departureDate: input.departureDate,
      today: input.today,
      nowMinutes,
    })
  ) {
    return false
  }
  if (input.departureDate < input.today) return true
  if (!input.pastCheckoutTime) return false
  if (hasCheckoutInitiated(input.events)) return false
  return true
}

export function shouldAutoCheckoutPrompt(input: {
  status: string
  departureDate: string
  today: string
  pastCheckoutTime: boolean
  events: ReservationEventRow[]
}): boolean {
  if (input.status !== 'checked_in') return false
  if (input.departureDate !== input.today) return false
  if (!input.pastCheckoutTime) return false
  if (hasCheckoutInitiated(input.events)) return false
  return true
}
