import { formatGhs } from '@/lib/format/money'

const PERCENT_KEYS = new Set(['vat', 'nhil', 'getfund', 'elevy', 'covid', 'tourism'])

const AMOUNT_LABELS: Record<string, string> = {
  amount: 'Balance',
  nightly: 'Nightly',
  weekly: 'Weekly',
  monthly: 'Monthly',
  total: 'Total',
  discount: 'Discount',
  vat: 'VAT',
  nhil: 'NHIL',
  getfund: 'GETFund',
  elevy: 'E-levy',
  covid: 'COVID levy',
  tourism: 'Tourism levy',
}

export interface MoneyAuditContext {
  actorRole?: string | null
  amount?: number | null
  paymentMethod?: string | null
  guestName?: string | null
  roomNumber?: string | number | null
  reservationId?: string | null
  invoiceId?: string | null
}

export function moneyAuditContext(input: MoneyAuditContext): Record<string, unknown> {
  const details: Record<string, unknown> = {}
  if (input.actorRole) details.actorRole = input.actorRole
  if (isFiniteNumber(input.amount)) details.amount = input.amount
  if (input.paymentMethod?.trim()) details.paymentMethod = input.paymentMethod.trim()
  if (input.guestName?.trim()) details.guestName = input.guestName.trim()
  if (input.roomNumber != null && String(input.roomNumber).trim()) {
    details.roomNumber = String(input.roomNumber)
  }
  if (input.reservationId) details.reservationId = input.reservationId
  if (input.invoiceId) details.invoiceId = input.invoiceId
  return details
}

/** Stores `keyBefore` / `keyAfter` when the number actually changed. */
export function putAmountChange(
  details: Record<string, unknown>,
  key: string,
  before: number | null | undefined,
  after: number | null | undefined,
): void {
  if (!isFiniteNumber(before) || !isFiniteNumber(after) || before === after) return
  details[`${key}Before`] = before
  details[`${key}After`] = after
}

export function amountChangeLines(details: Record<string, unknown> | null): string[] {
  if (!details) return []
  const lines: string[] = []
  const keys = new Set<string>(Object.keys(AMOUNT_LABELS))
  for (const field of Object.keys(details)) {
    if (field.endsWith('Before')) keys.add(field.slice(0, -'Before'.length))
  }
  for (const key of keys) {
    const before = details[`${key}Before`]
    const after = details[`${key}After`]
    if (!isFiniteNumber(before) || !isFiniteNumber(after) || before === after) continue
    lines.push(formatAmountChange(key, before, after))
  }
  return lines
}

export function legacyRateLines(details: Record<string, unknown> | null): string[] {
  if (!details) return []
  const before = asRecord(details.before)
  const after = asRecord(details.after)
  if (!before || !after) return []
  const lines: string[] = []
  const fields: Array<[string, string]> = [
    ['nightlyRate', 'Nightly'],
    ['weeklyRate', 'Weekly'],
    ['monthlyRate', 'Monthly'],
    ['total', 'Total'],
    ['discountAmount', 'Discount'],
  ]
  for (const [field, label] of fields) {
    const prev = before[field]
    const next = after[field]
    if (!isFiniteNumber(prev) || !isFiniteNumber(next) || prev === next) continue
    lines.push(`${label}: ${formatGhs(prev)} → ${formatGhs(next)}`)
  }
  return lines
}

function formatAmountChange(key: string, before: number, after: number): string {
  const label = AMOUNT_LABELS[key] ?? key
  if (PERCENT_KEYS.has(key)) return `${label}: ${formatPercent(before)} → ${formatPercent(after)}`
  return `${label}: ${formatGhs(before)} → ${formatGhs(after)}`
}

function formatPercent(value: number): string {
  const rounded = Math.round(value * 100) / 100
  return `${rounded}%`
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}
