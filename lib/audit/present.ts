import { amountChangeLines, legacyRateLines } from '@/lib/audit/money'
import { formatGhs } from '@/lib/format/money'

export type AuditViewerRole = 'owner' | 'manager'

export interface AuditPresentEntry {
  actorId: string | null
  actorName: string | null
  actorRole: string | null
  entityType: string
  entityId: string | null
  action: string
  summary: string
  details: Record<string, unknown> | null
}

const STAFF_ROLES = new Set(['owner', 'manager', 'receptionist', 'technician'])

const ENTITY_LABELS: Record<string, string> = {
  reservation: 'Reservation',
  room: 'Room',
  room_category: 'Category',
  hotel: 'Property',
  staff: 'Staff',
  guest: 'Guest',
  invoice: 'Invoice',
  complaint: 'Complaint',
  guest_request: 'Guest request',
  payment: 'Payment',
  access: 'Access',
  payroll: 'Payroll',
}

const ACTION_LABELS: Record<string, string> = {
  checked_in: 'Checked in',
  checked_out: 'Checked out',
  checkout_initiated: 'Checkout started',
  emergency_checkout: 'Emergency checkout',
  late_checkout_approved: 'Late checkout',
  status_changed: 'Status changed',
  room_moved: 'Room moved',
  no_show: 'No-show',
  no_show_room_released: 'No-show room released',
  dispute_hold_started: 'Dispute hold',
  dispute_hold_released: 'Dispute released',
  payment: 'Payment recorded',
  payment_initiated: 'Payment started',
  payment_abandoned: 'Payment abandoned',
  payment_voided: 'Payment voided',
  payment_method_corrected: 'Payment method corrected',
  deposit_initiated: 'Deposit started',
  deposit_refund: 'Deposit refunded',
  deposit_forfeit: 'Deposit forfeited',
  refund: 'Refund',
  pay_line_overridden: 'Pay line overridden',
  manual_commission_added: 'Commission added',
  compensation_updated: 'Pay profile updated',
  export: 'Guest data exported',
  erase: 'Guest data erased',
}

const MONEY_ACTIONS = new Set([
  'payment',
  'payment_initiated',
  'payment_abandoned',
  'payment_voided',
  'payment_method_corrected',
  'deposit_initiated',
  'deposit_refund',
  'deposit_forfeit',
  'refund',
  'late_checkout_approved',
  'emergency_checkout',
  'no_show',
  'no_show_room_released',
  'dispute_hold_started',
  'dispute_hold_released',
  'pay_line_overridden',
  'manual_commission_added',
  'compensation_updated',
  'export',
  'erase',
])

const RATE_SUMMARY = /nightly rate|weekly rate|monthly rate|tax rate/i

const MONEY_DETAIL_KEYS = new Set([
    'amount',
  'voidedAmount',
  'refundedOnlineGhs',
  'remainingPaid',
  'creditAmount',
])

const TEXT_DETAIL_LABELS: Record<string, string> = {
  paymentMethod: 'Method',
  method: 'Method',
  guestName: 'Guest',
  roomNumber: 'Room',
  reason: 'Reason',
  note: 'Note',
  from: 'From',
  to: 'To',
  fromStatus: 'From',
  toStatus: 'To',
  paymentStatus: 'Status',
  change: 'Change',
  channel: 'Channel',
  ruleText: 'Rule',
}

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isInternalAuditFailure(action: string): boolean {
  return action.endsWith('_failed')
}

export function entityLabel(type: string): string {
  return ENTITY_LABELS[type] ?? type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function actionLabel(action: string): string {
  return (
    ACTION_LABELS[action] ??
    action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  )
}

export function roleLabel(role: string | null | undefined): string | null {
  switch (role) {
    case 'owner':
      return 'Owner'
    case 'manager':
      return 'Manager'
    case 'receptionist':
      return 'Reception'
    case 'technician':
      return 'Technician'
    default:
      return null
  }
}

export function resolveActorRole(
  profileRole: string | null | undefined,
  details: Record<string, unknown> | null,
): string | null {
  const fromDetails = details?.actorRole
  if (typeof fromDetails === 'string' && STAFF_ROLES.has(fromDetails)) return fromDetails
  if (profileRole && STAFF_ROLES.has(profileRole)) return profileRole
  return null
}

export function actorDisplay(entry: Pick<AuditPresentEntry, 'actorId' | 'actorName' | 'actorRole'>): {
  name: string
  role: string | null
} {
  if (!entry.actorId) return { name: entry.actorName?.trim() || 'System', role: null }
  return {
    name: entry.actorName?.trim() || 'Staff',
    role: roleLabel(entry.actorRole),
  }
}

export function actorLine(entry: Pick<AuditPresentEntry, 'actorId' | 'actorName' | 'actorRole'>): string {
  const actor = actorDisplay(entry)
  return actor.role ? `${actor.name} · ${actor.role}` : actor.name
}

const CALENDAR_DAY = /^\d{4}-\d{2}-\d{2}$/

export function auditEntryDay(createdAt: string): string {
  const time = Date.parse(createdAt)
  if (Number.isNaN(time)) return ''
  return new Date(time).toISOString().slice(0, 10)
}

export function inAuditDateRange(createdAt: string, from: string, to: string): boolean {
  const start = CALENDAR_DAY.test(from) ? from : ''
  const end = CALENDAR_DAY.test(to) ? to : ''
  if (!start && !end) return true
  const day = auditEntryDay(createdAt)
  if (!day) return false
  if (start && day < start) return false
  if (end && day > end) return false
  return true
}

export function auditAmountNumber(details: Record<string, unknown> | null): number | null {
  if (!details) return null
  for (const key of MONEY_DETAIL_KEYS) {
    const value = details[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
  }
  return null
}

export function auditAmountText(details: Record<string, unknown> | null): string {
  if (!details) return ''
  for (const key of MONEY_DETAIL_KEYS) {
    const value = details[key]
    if (typeof value === 'number' && Number.isFinite(value)) return formatGhs(value)
  }
  const changes = amountChangeLines(details)
  if (changes.length > 0) return changes.join('; ')
  return ''
}

export function auditReasonText(details: Record<string, unknown> | null): string {
  if (!details) return ''
  const reason = details.reason
  if (typeof reason === 'string' && reason.trim()) return reason.trim()
  const note = details.note
  if (typeof note === 'string' && note.trim()) return note.trim()
  return ''
}

export function isMoneyOrException(
  entry: Pick<AuditPresentEntry, 'entityType' | 'action' | 'summary'>,
): boolean {
  if (entry.entityType === 'payment') return true
  if (MONEY_ACTIONS.has(entry.action)) return true
  if (/minimum waived/i.test(entry.summary)) return true
  if (/\bdiscount\b/i.test(entry.summary)) return true
  if (RATE_SUMMARY.test(entry.summary)) return true
  if (/\bvat\b|nhil|getfund|e-levy|covid levy|tourism levy/i.test(entry.summary)) return true
  return false
}

export function detailLines(
  details: Record<string, unknown> | null,
  options?: { omitMoney?: boolean },
): string[] {
  if (!details) return []
  const lines: string[] = []

  if (!options?.omitMoney) {
    for (const key of MONEY_DETAIL_KEYS) {
      const value = details[key]
      if (typeof value !== 'number' || !Number.isFinite(value)) continue
      lines.push(`${moneyDetailLabel(key)}: ${formatGhs(value)}`)
    }
  }

  for (const [key, label] of Object.entries(TEXT_DETAIL_LABELS)) {
    const value = details[key]
    if (typeof value !== 'string') continue
    const text = value.trim()
    if (!text) continue
    const shown = key === 'ruleText' && text.length > 120 ? `${text.slice(0, 117)}…` : text
    lines.push(`${label}: ${shown}`)
  }

  lines.push(...amountChangeLines(details), ...legacyRateLines(details))
  return lines
}

function moneyDetailLabel(key: string): string {
  switch (key) {
    case 'voidedAmount':
      return 'Voided'
    case 'refundedOnlineGhs':
      return 'Refunded online'
    case 'remainingPaid':
      return 'Still paid'
    case 'creditAmount':
      return 'Credit'
    default:
      return 'Amount'
  }
}

export function auditEntityHref(
  entry: Pick<AuditPresentEntry, 'entityType' | 'entityId' | 'details'>,
  viewerRole: AuditViewerRole,
): { href: string; label: string } | null {
  const base = viewerRole === 'owner' ? '/owner' : '/manager'
  const id = uuidOrNull(entry.entityId)

  switch (entry.entityType) {
    case 'reservation':
      return id ? { href: `${base}/reservations?open=${id}`, label: 'Open reservation' } : null
    case 'guest':
      return id ? { href: `${base}/guests?open=${id}`, label: 'Open guest' } : null
    case 'room':
      return id ? { href: `${base}/rooms?open=${id}`, label: 'Open room' } : null
    case 'invoice':
      return id ? { href: billingHref(viewerRole, id), label: 'Open invoice' } : null
    case 'payment': {
      const invoiceId = uuidOrNull(detailString(entry.details, 'invoiceId'))
      if (invoiceId) return { href: billingHref(viewerRole, invoiceId), label: 'Open invoice' }
      const reservationId = uuidOrNull(detailString(entry.details, 'reservationId'))
      if (reservationId) {
        return { href: `${base}/reservations?open=${reservationId}`, label: 'Open reservation' }
      }
      return null
    }
    default:
      return null
  }
}

function billingHref(viewerRole: AuditViewerRole, invoiceId: string): string {
  return viewerRole === 'owner'
    ? `/owner/billing?open=${invoiceId}`
    : `/manager/invoices?open=${invoiceId}`
}

function detailString(details: Record<string, unknown> | null, key: string): string | null {
  const value = details?.[key]
  return typeof value === 'string' ? value : null
}

function uuidOrNull(value: string | null | undefined): string | null {
  if (!value || !UUID.test(value)) return null
  return value
}
