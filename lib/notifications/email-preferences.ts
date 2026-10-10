/** Email alerts for owners and managers — subset of operational events. */
export const EMAIL_STAFF_TEMPLATE_KEYS = [
  'reservation_new_manager',
  'complaint_submitted',
  'complaint_completion_requested',
  'complaint_guest_approved',
  'complaint_invoice_submitted',
  'complaint_visit_scheduled',
  'complaint_guest_message',
  'guest_stay_chat',
  'guest_request',
  'guest_feedback',
  'guest_feedback_low',
  'staff_invite',
  'room_created',
  'ops_calendar_event',
  'payroll_submitted',
  'housekeeping_clean_done',
  'reservation_overstay',
  'checkout_approaching',
] as const

export type EmailStaffTemplateKey = (typeof EMAIL_STAFF_TEMPLATE_KEYS)[number]

/** Guest stay emails. Same hotel jsonb as staff alerts; missing keys default on. */
export const EMAIL_GUEST_STAY_TEMPLATE_KEYS = [
  'reservation_confirmed',
  'guest_checked_in',
  'guest_checked_out',
  'reservation_cancelled',
  'guest_checkout_notice',
] as const

export type EmailGuestStayTemplateKey = (typeof EMAIL_GUEST_STAY_TEMPLATE_KEYS)[number]

export const EMAIL_PREF_KEYS = [
  ...EMAIL_STAFF_TEMPLATE_KEYS,
  ...EMAIL_GUEST_STAY_TEMPLATE_KEYS,
] as const

export type EmailPrefKey = (typeof EMAIL_PREF_KEYS)[number]

export type NotificationEmailPrefs = Partial<Record<EmailPrefKey, boolean>>

export const EMAIL_PREF_GROUPS: {
  title: string
  description: string
  keys: EmailPrefKey[]
}[] = [
  {
    title: 'Guest stay messages',
    description: 'Email the guest for confirmation, check-in, check-out, and cancellation.',
    keys: [...EMAIL_GUEST_STAY_TEMPLATE_KEYS],
  },
  {
    title: 'Reservations',
    description: 'Booking alerts for your team inbox.',
    keys: ['reservation_new_manager', 'reservation_overstay', 'checkout_approaching'],
  },
  {
    title: 'Complaints & maintenance',
    description: 'Guest issues, sign-off, and technician invoices.',
    keys: [
      'complaint_submitted',
      'complaint_completion_requested',
      'complaint_guest_approved',
      'complaint_invoice_submitted',
      'complaint_visit_scheduled',
      'complaint_guest_message',
    ],
  },
  {
    title: 'Guest portal',
    description: 'Requests and reviews from the in-room guest app.',
    keys: ['guest_request', 'guest_feedback', 'guest_feedback_low', 'guest_stay_chat'],
  },
  {
    title: 'Staff',
    description: 'Invite emails for managers and receptionists.',
    keys: ['staff_invite'],
  },
  {
    title: 'Rooms & inventory',
    description: 'When managers add rooms to your property.',
    keys: ['room_created'],
  },
  {
    title: 'Operations calendar',
    description: 'When managers schedule team events.',
    keys: ['ops_calendar_event'],
  },
  {
    title: 'Housekeeping',
    description: 'When a clean is finished and the room can be sold again.',
    keys: ['housekeeping_clean_done'],
  },
  {
    title: 'Payroll',
    description: 'When a manager submits a draft for your approval.',
    keys: ['payroll_submitted'],
  },
]

export const EMAIL_PREF_LABELS: Record<EmailPrefKey, string> = {
  reservation_confirmed: 'Booking confirmation (guest)',
  guest_checked_in: 'Check-in portal link (guest)',
  guest_checked_out: 'Check-out thank-you and review link (guest)',
  reservation_cancelled: 'Cancellation notice (guest)',
  guest_checkout_notice: 'Checkout reminder before 12:00 PM (guest)',
  reservation_new_manager: 'New booking alert',
  complaint_submitted: 'New guest complaint',
  complaint_completion_requested: 'Job ready for approval',
  complaint_guest_approved: 'Guest sign-off received',
  complaint_invoice_submitted: 'Technician invoice submitted',
  complaint_visit_scheduled: 'Maintenance visit scheduled',
  complaint_guest_message: 'Guest chat message',
  guest_stay_chat: 'Stay chat message',
  guest_request: 'Guest portal request',
  guest_feedback: 'Guest review submitted',
  guest_feedback_low: 'Low guest review (≤2 stars)',
  staff_invite: 'Staff invite email (manager / receptionist)',
  room_created: 'New room added by manager',
  ops_calendar_event: 'Ops calendar event scheduled (team email)',
  payroll_submitted: 'Payroll draft awaiting approval',
  housekeeping_clean_done: 'Clean complete — room available again',
  reservation_overstay: 'Overstay alert',
  checkout_approaching: 'Checkout getting close',
}

/** Staff invite emails always send — onboarding must not be blocked by prefs. */
export const EMAIL_ALWAYS_SEND = new Set<EmailPrefKey>(['staff_invite'])

/** Transactional guest emails — always send when Resend is configured. */
export const GUEST_EMAIL_TEMPLATE_KEYS = [
  'guest_complaint_update',
  'guest_request_update',
  'guest_receipt',
  'guest_complaint_message',
] as const

export type GuestEmailTemplateKey = (typeof GUEST_EMAIL_TEMPLATE_KEYS)[number]

export function defaultNotificationEmailPrefs(): Record<EmailPrefKey, boolean> {
  return Object.fromEntries(EMAIL_PREF_KEYS.map((k) => [k, true])) as Record<EmailPrefKey, boolean>
}

export function mergeEmailPrefs(
  stored: NotificationEmailPrefs | null | undefined,
): Record<EmailPrefKey, boolean> {
  const base = defaultNotificationEmailPrefs()
  if (!stored || typeof stored !== 'object') return base
  for (const key of EMAIL_PREF_KEYS) {
    if (typeof stored[key] === 'boolean') base[key] = stored[key]!
  }
  return base
}

export function isEmailTemplateEnabled(
  prefs: Record<EmailPrefKey, boolean>,
  templateKey: string,
): boolean {
  if (EMAIL_ALWAYS_SEND.has(templateKey as EmailPrefKey)) return true
  if (!(EMAIL_PREF_KEYS as readonly string[]).includes(templateKey)) return false
  return prefs[templateKey as EmailPrefKey] !== false
}
