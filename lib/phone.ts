import { z } from 'zod'

export const phoneSchema = z
  .string()
  .min(1, 'Phone number is required')
  .refine((value) => value.replace(/\D/g, '').length >= 9, 'Enter a valid phone number')

export function phoneDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

export function hasPhoneNumber(phone: string | null | undefined): boolean {
  return Boolean(phone?.trim())
}

/** Normalize Ghana numbers to E.164 (+233…). */
export function toE164(phone: string, countryCode = '233'): string {
  let digits = phoneDigits(phone)
  if (!digits) return ''

  if (digits.startsWith('0')) {
    digits = countryCode + digits.slice(1)
  } else if (digits.length <= 10 && !digits.startsWith(countryCode)) {
    digits = countryCode + digits
  }

  return digits.startsWith('+') ? digits : `+${digits}`
}

/** International digits for wa.me (no +, no leading 0). */
export function whatsAppDigits(phone: string): string {
  return phoneDigits(toE164(phone))
}

export function telHref(phone: string): string {
  const e164 = toE164(phone)
  return e164 ? `tel:${e164}` : ''
}

/**
 * Click-to-chat URL for a specific number. Empty when the phone cannot be
 * normalized — never returns a number-less wa.me/?text= link.
 */
export function whatsAppHref(phone: string, message?: string): string {
  const digits = whatsAppDigits(phone)
  if (!digits) return ''
  const base = `https://wa.me/${digits}`
  return message ? `${base}?text=${encodeURIComponent(message)}` : base
}

/** Open the recipient’s WhatsApp chat in the same user-gesture tick. */
export function openWhatsAppChat(phone: string, message?: string): boolean {
  const href = whatsAppHref(phone, message)
  if (!href || typeof document === 'undefined') return false
  const a = document.createElement('a')
  a.href = href
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  a.remove()
  return true
}

export function guestPortalWhatsAppMessage(input: {
  guestName?: string | null
  roomNumber?: string | null
  pin?: string | null
  url: string
}): string {
  const name = input.guestName?.trim() || 'there'
  const room = input.roomNumber?.trim()
  if (input.pin) {
    return `Hi ${name}, welcome to ${room ? `Room ${room}` : 'your stay'}. Open the property guest portal QR, then sign in with your room number and this PIN: ${input.pin}. You can also use this personal link: ${input.url}`
  }
  return `Hi ${name}, here is your guest portal access link${
    room ? ` for Room ${room}` : ''
  }: ${input.url}`
}
