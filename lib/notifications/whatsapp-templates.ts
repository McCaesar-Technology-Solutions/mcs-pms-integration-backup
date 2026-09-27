import type { NotificationEventKey, NotificationPayloads } from '@/lib/notifications/catalog'
import { appUrl } from '@/lib/notifications/app-url'
import { smsGuestEnterUrl, smsRoom, smsShortDate, formatStayAmount } from '@/lib/notifications/sms-format'

/** Guest stay events that may send a business-initiated WhatsApp template. */
export const WHATSAPP_TEMPLATE_EVENTS = [
  'guest_checked_in',
  'reservation_confirmed',
  'guest_checked_out',
  'reservation_cancelled',
] as const

export type WhatsAppTemplateEvent = (typeof WHATSAPP_TEMPLATE_EVENTS)[number]

/** Env var names. Values are Termii template ids, not message text. */
export const WHATSAPP_TEMPLATE_ENV: Record<WhatsAppTemplateEvent, string> = {
  guest_checked_in: 'TERMII_TPL_GUEST_CHECKED_IN',
  reservation_confirmed: 'TERMII_TPL_RESERVATION_CONFIRMED',
  guest_checked_out: 'TERMII_TPL_GUEST_CHECKED_OUT',
  reservation_cancelled: 'TERMII_TPL_RESERVATION_CANCELLED',
}

/** Variable names in template order. Termii `data` uses these keys. */
export const WHATSAPP_TEMPLATE_VARIABLES: Record<WhatsAppTemplateEvent, readonly string[]> = {
  guest_checked_in: ['guest_name', 'hotel_name', 'room', 'checkout', 'portal_url'],
  reservation_confirmed: ['guest_name', 'hotel_name', 'room', 'check_in', 'check_out'],
  guest_checked_out: ['guest_name', 'hotel_name', 'payment', 'follow_url'],
  reservation_cancelled: ['guest_name', 'hotel_name', 'check_in', 'check_out'],
}

export function isWhatsAppTemplateEvent(event: string): event is WhatsAppTemplateEvent {
  return (WHATSAPP_TEMPLATE_EVENTS as readonly string[]).includes(event)
}

export function resolveWhatsAppTemplateId(event: WhatsAppTemplateEvent): string | null {
  const id = process.env[WHATSAPP_TEMPLATE_ENV[event]]?.trim()
  return id || null
}

export function missingWhatsAppStayTemplateEnv(): string[] {
  return WHATSAPP_TEMPLATE_EVENTS.map((event) => WHATSAPP_TEMPLATE_ENV[event]).filter(
    (name) => !process.env[name]?.trim(),
  )
}

export interface WhatsAppTemplateDelivery {
  templateId: string
  variables: Record<string, string>
}

function roomLabel(roomNumber: string | null): string {
  return smsRoom(roomNumber)
}

export function buildWhatsAppTemplate(
  event: NotificationEventKey,
  payload: NotificationPayloads[NotificationEventKey],
  hotelName: string,
): WhatsAppTemplateDelivery | null {
  if (!isWhatsAppTemplateEvent(event)) return null
  const templateId = resolveWhatsAppTemplateId(event)
  if (!templateId) return null

  const property = hotelName.trim() || 'MOJO Apartments'

  if (event === 'guest_checked_in') {
    const row = payload as NotificationPayloads['guest_checked_in']
    return {
      templateId,
      variables: {
        guest_name: row.guestName.trim(),
        hotel_name: property,
        room: roomLabel(row.roomNumber),
        checkout: smsShortDate(row.checkOut),
        portal_url: smsGuestEnterUrl(row.portalToken),
      },
    }
  }

  if (event === 'reservation_confirmed') {
    const row = payload as NotificationPayloads['reservation_confirmed']
    return {
      templateId,
      variables: {
        guest_name: row.guestName.trim(),
        hotel_name: property,
        room: roomLabel(row.roomNumber),
        check_in: smsShortDate(row.checkIn),
        check_out: smsShortDate(row.checkOut),
      },
    }
  }

  if (event === 'guest_checked_out') {
    const row = payload as NotificationPayloads['guest_checked_out']
    const amount = formatStayAmount(row.totalGhs)
    const payment = row.paid ? `Total GHS ${amount} — paid` : `Balance GHS ${amount} due`
    const followPath = row.followPath?.trim()
    const followUrl = followPath
      ? appUrl(followPath.startsWith('/') ? followPath : `/${followPath}`)
      : '—'
    return {
      templateId,
      variables: {
        guest_name: row.guestName.trim(),
        hotel_name: property,
        payment,
        follow_url: followUrl,
      },
    }
  }

  const row = payload as NotificationPayloads['reservation_cancelled']
  return {
    templateId,
    variables: {
      guest_name: row.guestName.trim(),
      hotel_name: property,
      check_in: smsShortDate(row.checkIn),
      check_out: smsShortDate(row.checkOut),
    },
  }
}
