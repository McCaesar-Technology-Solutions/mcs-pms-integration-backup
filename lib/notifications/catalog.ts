import { appUrl } from '@/lib/notifications/app-url'
import type { StaffEmailContent } from '@/lib/notifications/email-template'
import { smsGuestEnterUrl, smsLine, smsRoom, smsShortDate, smsTruncate, smsUrl, buildGuestCheckedOutSms, formatStayAmount } from '@/lib/notifications/sms-format'

/** Channels the catalog may send. WhatsApp is listed only when a template id exists. */
export type CatalogChannel = 'sms' | 'email' | 'whatsapp'

/**
 * How WhatsApp is allowed for an event.
 * `template` — business-initiated, Termii template id in env.
 * `sms-only` — phone alert stays SMS. No free-form WhatsApp stand-in.
 * `session-only` — free-form reply after the guest opened the chat window.
 */
export type WhatsAppPolicy = 'template' | 'sms-only' | 'session-only'

export interface CatalogEvent {
  key: string
  audience: 'guest' | 'staff'
  channels: readonly CatalogChannel[]
  whatsapp: WhatsAppPolicy
}

export interface ReservationNewManagerPayload {
  guestName: string
  roomNumber: string | null
  checkIn: string
  checkOut: string
  channel: string
}

export interface GuestStayContact {
  guestId: string | null
  phone: string | null
}

export interface GuestReservationConfirmedPayload extends GuestStayContact {
  guestName: string
  roomNumber: string | null
  checkIn: string
  checkOut: string
}

export interface GuestCheckedInPayload extends GuestStayContact {
  guestName: string
  roomNumber: string | null
  checkOut: string
  portalToken: string
}

export interface GuestCheckedOutPayload extends GuestStayContact {
  guestName: string
  totalGhs: number
  paid: boolean
  followPath: string | null
}

export interface GuestReservationCancelledPayload extends GuestStayContact {
  guestName: string
  checkIn: string
  checkOut: string
}

export interface HousekeepingCleanDonePayload {
  roomNumber: string | null
  completedByName: string
}

export interface ReservationOverstayPayload {
  guestName: string
  checkOut: string
}

export interface GuestCheckoutNoticePayload extends GuestStayContact {
  guestName: string
  roomNumber: string | null
  /** `eve` is noon the day before. `morning` is 6:00 AM on checkout day. */
  lead: 'eve' | 'morning'
}

export interface CheckoutApproachingPayload {
  guestName: string
  roomNumber: string | null
  lead: 'eve' | 'morning'
}

export interface NotificationPayloads {
  reservation_new_manager: ReservationNewManagerPayload
  reservation_confirmed: GuestReservationConfirmedPayload
  guest_checked_in: GuestCheckedInPayload
  guest_checked_out: GuestCheckedOutPayload
  reservation_cancelled: GuestReservationCancelledPayload
  housekeeping_clean_done: HousekeepingCleanDonePayload
  reservation_overstay: ReservationOverstayPayload
  guest_checkout_notice: GuestCheckoutNoticePayload
  checkout_approaching: CheckoutApproachingPayload
}

export type NotificationEventKey = keyof NotificationPayloads

/**
 * Delivery contract. New events are added here and sent only through `dispatchNotification`.
 * Guest stay WhatsApp is sent only when that event's Termii template id is set.
 */
export const NOTIFICATION_CATALOG: {
  [K in NotificationEventKey]: CatalogEvent & { key: K }
} = {
  reservation_new_manager: {
    key: 'reservation_new_manager',
    audience: 'staff',
    channels: ['sms', 'email'],
    whatsapp: 'sms-only',
  },
  reservation_confirmed: {
    key: 'reservation_confirmed',
    audience: 'guest',
    channels: ['sms', 'email'],
    whatsapp: 'template',
  },
  guest_checked_in: {
    key: 'guest_checked_in',
    audience: 'guest',
    channels: ['sms', 'email'],
    whatsapp: 'template',
  },
  guest_checked_out: {
    key: 'guest_checked_out',
    audience: 'guest',
    channels: ['sms', 'email'],
    whatsapp: 'template',
  },
  reservation_cancelled: {
    key: 'reservation_cancelled',
    audience: 'guest',
    channels: ['sms', 'email'],
    whatsapp: 'template',
  },
  housekeeping_clean_done: {
    key: 'housekeeping_clean_done',
    audience: 'staff',
    channels: ['sms', 'email'],
    whatsapp: 'sms-only',
  },
  reservation_overstay: {
    key: 'reservation_overstay',
    audience: 'staff',
    channels: ['sms', 'email'],
    whatsapp: 'sms-only',
  },
  guest_checkout_notice: {
    key: 'guest_checkout_notice',
    audience: 'guest',
    channels: ['sms', 'email'],
    whatsapp: 'sms-only',
  },
  checkout_approaching: {
    key: 'checkout_approaching',
    audience: 'staff',
    channels: ['sms', 'email'],
    whatsapp: 'sms-only',
  },
}

/**
 * Technician alerts. SMS only — these accounts are phone invites, and email must
 * not be added without changing this list and its test.
 */
export const PHONE_ONLY_CATALOG = {
  complaint_assigned: {
    key: 'complaint_assigned',
    audience: 'staff',
    channels: ['sms'],
    whatsapp: 'sms-only',
  },
  complaint_estimate_approved: {
    key: 'complaint_estimate_approved',
    audience: 'staff',
    channels: ['sms'],
    whatsapp: 'sms-only',
  },
  complaint_rejected: {
    key: 'complaint_rejected',
    audience: 'staff',
    channels: ['sms'],
    whatsapp: 'sms-only',
  },
  housekeeping_assigned: {
    key: 'housekeeping_assigned',
    audience: 'staff',
    channels: ['sms'],
    whatsapp: 'sms-only',
  },
} as const satisfies Record<string, CatalogEvent>

export function renderReservationNewManager(payload: ReservationNewManagerPayload): {
  smsBody: string
  email: StaffEmailContent
} {
  const guestName = payload.guestName.trim()
  const room = smsRoom(payload.roomNumber)
  const source = payload.channel.replace(/_/g, ' ')
  const stay = `Check-in ${smsShortDate(payload.checkIn)} · checkout ${smsShortDate(payload.checkOut)}`

  return {
    smsBody: smsLine(
      'MOJO: New reservation',
      `${guestName} · ${room}`,
      stay,
      `Source: ${source}`,
      smsUrl('/manager/reservations'),
    ),
    email: {
      subject: `New booking · ${guestName} · ${room}`,
      preview: 'A new reservation was created for your property.',
      lines: [`Guest: ${guestName}`, room, stay, `Source: ${source}`],
      actionUrl: appUrl('/manager/reservations'),
      actionLabel: 'View reservations',
    },
  }
}

const GUEST_EMAIL_FOOTER = 'This message is about your stay.'

export function renderGuestReservationConfirmed(
  payload: GuestReservationConfirmedPayload,
  hotelName: string,
): { smsBody: string; email: StaffEmailContent } {
  const guestName = payload.guestName.trim()
  const room = smsRoom(payload.roomNumber)
  const stay = `Check-in ${smsShortDate(payload.checkIn)} · checkout ${smsShortDate(payload.checkOut)}`

  return {
    smsBody: smsLine(
      `MOJO: Booking confirmed for ${guestName}`,
      room,
      stay,
      smsUrl('/guest'),
    ),
    email: {
      subject: `Booking confirmed · ${hotelName}`,
      preview: `Your stay at ${hotelName} is confirmed.`,
      lines: [hotelName, `Guest: ${guestName}`, room, stay],
      actionUrl: appUrl('/guest'),
      actionLabel: 'Guest portal',
      footer: GUEST_EMAIL_FOOTER,
    },
  }
}

export function renderGuestCheckedIn(
  payload: GuestCheckedInPayload,
  hotelName: string,
): { smsBody: string; email: StaffEmailContent } {
  const guestName = payload.guestName.trim()
  const room = payload.roomNumber ? `Room ${payload.roomNumber}` : 'Your room'
  const portalUrl = smsGuestEnterUrl(payload.portalToken)

  return {
    smsBody: smsLine(
      `MOJO: Welcome ${guestName}!`,
      `${room} · checkout ${smsShortDate(payload.checkOut)}`,
      'Guest portal:',
      portalUrl,
    ),
    email: {
      subject: `You're checked in · ${hotelName}`,
      preview: `Welcome to ${hotelName}. Your guest portal is ready.`,
      lines: [
        hotelName,
        `Welcome ${guestName}.`,
        `${room} · checkout ${smsShortDate(payload.checkOut)}`,
        'Use the guest portal for requests during your stay.',
      ],
      actionUrl: portalUrl,
      actionLabel: 'Open guest portal',
      footer: GUEST_EMAIL_FOOTER,
    },
  }
}

export function renderGuestCheckedOut(
  payload: GuestCheckedOutPayload,
  hotelName: string,
): { smsBody: string; email: StaffEmailContent } {
  const guestName = payload.guestName.trim()
  const amount = formatStayAmount(payload.totalGhs)
  const payment = payload.paid
    ? `Total GHS ${amount} — paid. Thank you!`
    : `Balance GHS ${amount} due. See front desk.`
  const followPath = payload.followPath?.trim()
  const followUrl = followPath
    ? appUrl(followPath.startsWith('/') ? followPath : `/${followPath}`)
    : undefined

  return {
    smsBody: buildGuestCheckedOutSms({
      guestName,
      totalGhs: payload.totalGhs,
      paid: payload.paid,
      followPath,
    }),
    email: {
      subject: `Thank you for staying · ${hotelName}`,
      preview: payload.paid
        ? `Your stay at ${hotelName} is paid in full.`
        : `Your stay at ${hotelName} has a balance due.`,
      lines: [hotelName, `Thank you ${guestName}.`, payment],
      ...(followUrl
        ? { actionUrl: followUrl, actionLabel: 'Follow and leave a review' }
        : {}),
      footer: GUEST_EMAIL_FOOTER,
    },
  }
}

export function renderGuestReservationCancelled(
  payload: GuestReservationCancelledPayload,
  hotelName: string,
): { smsBody: string; email: StaffEmailContent } {
  const guestName = payload.guestName.trim()
  const stay = `${smsShortDate(payload.checkIn)} – ${smsShortDate(payload.checkOut)}`

  return {
    smsBody: smsLine(
      `MOJO: Booking cancelled for ${guestName}`,
      `Was ${stay}.`,
      'Contact the property if this is unexpected.',
    ),
    email: {
      subject: `Booking cancelled · ${hotelName}`,
      preview: `Your stay at ${hotelName} (${stay}) was cancelled.`,
      lines: [
        hotelName,
        `Booking cancelled for ${guestName}.`,
        `Original dates: ${stay}.`,
        'Contact the property if this is unexpected.',
      ],
      footer: GUEST_EMAIL_FOOTER,
    },
  }
}

export function renderHousekeepingCleanDone(payload: HousekeepingCleanDonePayload): {
  smsBody: string
  email: StaffEmailContent
} {
  const room = payload.roomNumber ? `Room ${payload.roomNumber}` : 'A room'
  const who = payload.completedByName.trim() || 'Housekeeping'
  const finished = `${who} finished cleaning${payload.roomNumber ? ` room ${payload.roomNumber}` : ''}.`

  return {
    smsBody: smsLine(
      'MOJO: Cleaning complete',
      room,
      `${who} finished cleaning.`,
      'The room is available again.',
      smsUrl('/manager/housekeeping'),
    ),
    email: {
      subject: payload.roomNumber ? `Room ${payload.roomNumber} is available` : 'A room is available',
      preview: finished,
      lines: [finished, 'The room is available again.'],
      actionUrl: appUrl('/manager/housekeeping'),
      actionLabel: 'Open housekeeping board',
    },
  }
}

export function renderGuestCheckoutNotice(
  payload: GuestCheckoutNoticePayload,
  hotelName: string,
): { smsBody: string; email: StaffEmailContent } {
  const guestName = payload.guestName.trim()
  const room = payload.roomNumber ? `Room ${payload.roomNumber}` : 'Your room'
  const when = payload.lead === 'eve' ? 'tomorrow' : 'today'
  const line = `Checkout is 12:00 PM ${when}.`
  const extend = 'To extend your stay, contact the manager or receptionist.'

  return {
    smsBody: smsLine(`MOJO: Checkout reminder for ${guestName}`, room, line, extend),
    email: {
      subject: `Checkout at 12:00 PM · ${hotelName}`,
      preview: line,
      lines: [hotelName, guestName, room, line, extend],
      footer: GUEST_EMAIL_FOOTER,
    },
  }
}

export function renderCheckoutApproaching(payload: CheckoutApproachingPayload): {
  smsBody: string
  email: StaffEmailContent
} {
  const guestName = payload.guestName.trim()
  const room = smsRoom(payload.roomNumber)
  const when = payload.lead === 'eve' ? 'tomorrow at 12:00 PM' : 'today at 12:00 PM'
  const line = `${guestName} checks out ${when}.`

  return {
    smsBody: smsLine(
      'MOJO: Checkout getting close',
      `${guestName} · ${room}`,
      line,
      smsUrl('/manager/reservations'),
    ),
    email: {
      subject: `Checkout getting close · ${guestName}`,
      preview: line,
      lines: [line, room],
      actionUrl: appUrl('/manager/reservations'),
      actionLabel: 'View reservations',
    },
  }
}

export function renderReservationOverstay(payload: ReservationOverstayPayload): {
  smsBody: string
  email: StaffEmailContent
} {
  const guestName = payload.guestName.trim()
  return {
    smsBody: smsLine(
      `MOJO: Overstay — ${guestName}`,
      `Departure ${payload.checkOut}.`,
      'Front desk follow-up needed.',
      smsUrl('/manager/reservations'),
    ),
    email: {
      subject: `Overstay alert · ${guestName}`,
      preview: 'A guest has passed checkout time without departing.',
      lines: [`Guest: ${guestName}`, `Scheduled departure: ${payload.checkOut}`],
      actionUrl: appUrl('/manager/reservations'),
      actionLabel: 'View reservations',
    },
  }
}

export function renderCatalogNotification(
  event: NotificationEventKey,
  payload: NotificationPayloads[NotificationEventKey],
  hotelName = 'MOJO Apartments',
): { smsBody: string; email: StaffEmailContent } {
  switch (event) {
    case 'reservation_new_manager':
      return renderReservationNewManager(payload as NotificationPayloads['reservation_new_manager'])
    case 'reservation_confirmed':
      return renderGuestReservationConfirmed(
        payload as NotificationPayloads['reservation_confirmed'],
        hotelName,
      )
    case 'guest_checked_in':
      return renderGuestCheckedIn(payload as NotificationPayloads['guest_checked_in'], hotelName)
    case 'guest_checked_out':
      return renderGuestCheckedOut(payload as NotificationPayloads['guest_checked_out'], hotelName)
    case 'reservation_cancelled':
      return renderGuestReservationCancelled(
        payload as NotificationPayloads['reservation_cancelled'],
        hotelName,
      )
    case 'housekeeping_clean_done':
      return renderHousekeepingCleanDone(payload as NotificationPayloads['housekeeping_clean_done'])
    case 'reservation_overstay':
      return renderReservationOverstay(payload as NotificationPayloads['reservation_overstay'])
    case 'guest_checkout_notice':
      return renderGuestCheckoutNotice(
        payload as NotificationPayloads['guest_checkout_notice'],
        hotelName,
      )
    case 'checkout_approaching':
      return renderCheckoutApproaching(payload as NotificationPayloads['checkout_approaching'])
    default: {
      const unreachable: never = event
      throw new Error(`No catalog renderer for ${unreachable}`)
    }
  }
}

export type PhoneOnlyEventKey = keyof typeof PHONE_ONLY_CATALOG

export function renderPhoneOnlySms(
  event: PhoneOnlyEventKey,
  input: { ref: string; detail?: string | null; label?: string; priority?: string; roomLine?: string },
): string {
  switch (event) {
    case 'complaint_assigned':
      return smsLine(
        'MOJO: New maintenance assignment',
        input.ref,
        smsTruncate(input.detail ?? '', 160),
        smsUrl('/technician/tasks'),
      )
    case 'complaint_estimate_approved':
      return smsLine(
        'MOJO: Invoice approved',
        input.ref,
        'You can now start the job.',
        smsUrl('/technician/tasks'),
      )
    case 'complaint_rejected':
      return smsLine(
        'MOJO: Job sent back',
        input.ref,
        smsTruncate(input.detail ?? '', 160),
        smsUrl('/technician/tasks'),
      )
    case 'housekeeping_assigned':
      return smsLine(
        `MOJO: New ${(input.label ?? 'task').toLowerCase()} task [${input.priority ?? ''}]`,
        input.roomLine ?? 'No room',
        input.detail ? smsTruncate(input.detail, 160) : null,
        smsUrl('/technician/tasks'),
      )
    default: {
      const unreachable: never = event
      throw new Error(`No SMS renderer for ${unreachable}`)
    }
  }
}

export function notificationIdempotencyKey(
  event: NotificationEventKey,
  entityId: string,
  channel: CatalogChannel,
  recipient: string,
): string {
  return `${event}:${entityId}:${channel}:${recipient}`
}
