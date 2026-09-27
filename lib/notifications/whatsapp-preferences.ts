/** WhatsApp toggles for guest stay templates. Missing keys default to enabled. */
export const WHATSAPP_PREF_KEYS = [
  'guest_checked_in',
  'reservation_confirmed',
  'guest_checked_out',
  'reservation_cancelled',
] as const

export type WhatsAppPrefKey = (typeof WHATSAPP_PREF_KEYS)[number]

export type NotificationWhatsAppPrefs = Partial<Record<WhatsAppPrefKey, boolean>>

export const WHATSAPP_PREF_LABELS: Record<WhatsAppPrefKey, string> = {
  guest_checked_in: 'Check-in portal link',
  reservation_confirmed: 'Booking confirmation',
  guest_checked_out: 'Check-out thank-you and review link',
  reservation_cancelled: 'Cancellation notice',
}

export function defaultNotificationWhatsAppPrefs(): Record<WhatsAppPrefKey, boolean> {
  return Object.fromEntries(WHATSAPP_PREF_KEYS.map((key) => [key, true])) as Record<
    WhatsAppPrefKey,
    boolean
  >
}

export function mergeWhatsAppPrefs(
  stored: NotificationWhatsAppPrefs | null | undefined,
): Record<WhatsAppPrefKey, boolean> {
  const base = defaultNotificationWhatsAppPrefs()
  if (!stored || typeof stored !== 'object') return base
  for (const key of WHATSAPP_PREF_KEYS) {
    if (typeof stored[key] === 'boolean') base[key] = stored[key]!
  }
  return base
}

export function isWhatsAppTemplateEnabled(
  prefs: Record<WhatsAppPrefKey, boolean>,
  templateKey: string,
): boolean {
  if (!(WHATSAPP_PREF_KEYS as readonly string[]).includes(templateKey)) return false
  return prefs[templateKey as WhatsAppPrefKey] !== false
}
