import type { Availability, DbInvoice, Reservation } from '@/types'
import { formatMonthLabel } from '@/lib/dates/ops-date'
import {
  ARRIVING_STATUSES,
  DEPARTING_STATUSES,
  filterMetricsEligible,
  isOccupyingReservationStatus,
  isOpenBookingStatus,
} from '@/lib/reservations/lifecycle'

export interface ChannelPerf {
  channel: Reservation['source']
  bookings: number
  revenue: number
}

export interface GraSummary {
  period: string
  totalRevenue: number
  totalTax: number
  taxRate: number
  invoicesIssued: number
  invoicesPaid: number
  status: 'pending' | 'submitted' | 'approved'
}

export interface TodayOperations {
  guestsInHouse: number
  arrivalsToday: number
  departuresToday: number
}

export interface RevenueMonthSnapshot {
  /** YYYY-MM */
  monthKey: string
  /** Display label — e.g. "August" or "August 2025" when outside the current year. */
  label: string
  amount: number
  revPar: number
  /** vs the immediately previous calendar month */
  changePercent: number | null
  compareLabel: string
  compareAmount: number
}

export interface RevenueTrend {
  thisMonth: number
  lastMonth: number
  /** Calendar month before last — e.g. July when now is September. */
  priorMonth: number
  /** Paid revenue from Jan 1 through today. */
  ytd: number
  /** YYYY-MM for the current calendar month. */
  thisMonthKey: string
  /** YYYY-MM for the prior calendar month. */
  lastMonthKey: string
  /** Calendar name for the current month — e.g. "September". */
  thisMonthLabel: string
  /** Calendar name for the prior month — e.g. "August". */
  lastMonthLabel: string
  /** Calendar name for the month before last — e.g. "July". */
  priorMonthLabel: string
  /** MTD vs last full calendar month. */
  changePercent: number | null
  /** Last month vs the month before that. */
  lastMonthChangePercent: number | null
  /**
   * Month-to-date RevPAR: paid MTD revenue ÷ (rooms × days elapsed this month, inclusive).
   * 0 when room count is unknown or zero.
   */
  revPar: number
  /** Full prior-month RevPAR: paid last month ÷ (rooms × days in that month). */
  lastMonthRevPar: number
  /** YTD RevPAR: paid YTD ÷ (rooms × days from Jan 1 through today). */
  ytdRevPar: number
  /**
   * Prior calendar months available for history (excludes the live current month).
   * Newest first — typically 12 entries.
   */
  historyMonths: RevenueMonthSnapshot[]
}

const MONTH_KEY_RE = /^\d{4}-\d{2}$/
export const REVENUE_HISTORY_MONTHS = 12

function monthKeyFromIso(iso: string): string {
  return iso.slice(0, 7)
}

export function monthKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

function daysInCalendarMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate()
}

function daysYearToDate(now: Date): number {
  const start = new Date(now.getFullYear(), 0, 1)
  start.setHours(12, 0, 0, 0)
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  end.setHours(12, 0, 0, 0)
  return Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1)
}

function formatHistoryMonthLabel(date: Date, now: Date): string {
  const name = formatMonthLabel(date)
  if (date.getFullYear() === now.getFullYear()) return name
  return `${name} ${date.getFullYear()}`
}

/** Prior month keys newest-first, excluding the current calendar month. */
export function listRevenueHistoryMonthKeys(
  now: Date = new Date(),
  count = REVENUE_HISTORY_MONTHS,
): string[] {
  const keys: string[] = []
  for (let i = 1; i <= count; i++) {
    keys.push(monthKeyFromDate(new Date(now.getFullYear(), now.getMonth() - i, 1)))
  }
  return keys
}

/** Classic RevPAR: revenue / (rooms × available room-nights in the period). */
export function computePeriodRevPar(
  periodRevenue: number,
  roomCount: number,
  daysElapsed: number,
): number {
  if (roomCount <= 0 || periodRevenue <= 0 || daysElapsed <= 0) return 0
  return Math.round(periodRevenue / (roomCount * daysElapsed))
}

export interface ResolvedRevenueMonth {
  /** Selected month as YYYY-MM. */
  monthKey: string
  /** True when selection is the live current calendar month. */
  isCurrent: boolean
  /**
   * True when the request used a legacy alias (mtd / last_month / ytd) or an
   * unsupported/future key that was coerced to current.
   */
  normalized: boolean
}

/**
 * Resolve ?period= to a concrete YYYY-MM.
 * - Current month is always the default primary.
 * - Legacy aliases: mtd/current/ytd → current; last_month → prior YYYY-MM.
 * - Any of the last {@link REVENUE_HISTORY_MONTHS} prior months are selectable.
 * - Future or older-than-window keys → current (auto-switch / invalid).
 */
export function resolveRevenueMonthSelection(
  periodParam: string | null | undefined,
  now: Date = new Date(),
  historyKeys: readonly string[] = listRevenueHistoryMonthKeys(now),
): ResolvedRevenueMonth {
  const currentKey = monthKeyFromDate(now)
  const lastKey = historyKeys[0] ?? monthKeyFromDate(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const allowed = new Set(historyKeys)
  const raw = periodParam?.trim() || ''

  if (!raw || raw === 'mtd' || raw === 'current') {
    return { monthKey: currentKey, isCurrent: true, normalized: Boolean(raw) }
  }

  // YTD demoted from primary control — land on current month.
  if (raw === 'ytd') {
    return { monthKey: currentKey, isCurrent: true, normalized: true }
  }

  if (raw === 'last_month') {
    return { monthKey: lastKey, isCurrent: false, normalized: true }
  }

  if (MONTH_KEY_RE.test(raw)) {
    if (raw === currentKey) {
      return { monthKey: currentKey, isCurrent: true, normalized: false }
    }
    if (allowed.has(raw)) {
      return { monthKey: raw, isCurrent: false, normalized: false }
    }
    // Future or outside the history window → current primary.
    return { monthKey: currentKey, isCurrent: true, normalized: true }
  }

  return { monthKey: currentKey, isCurrent: true, normalized: true }
}

/** @deprecated Prefer resolveRevenueMonthSelection — kept for any stray callers. */
export function parseRevenuePeriod(value?: string | null): 'mtd' | 'last_month' | 'ytd' {
  const resolved = resolveRevenueMonthSelection(value)
  if (!resolved.isCurrent) return 'last_month'
  return 'mtd'
}

function sumPaidByMonth(invoices: DbInvoice[]): Map<string, number> {
  const totals = new Map<string, number>()
  for (const inv of invoices) {
    if (inv.payment_status !== 'paid') continue
    const date = inv.paid_at ?? inv.issued_at
    if (!date) continue
    const key = monthKeyFromIso(date)
    totals.set(key, (totals.get(key) ?? 0) + (inv.total_amount ?? 0))
  }
  return totals
}

function buildHistoryMonths(
  paidByMonth: Map<string, number>,
  now: Date,
  roomCount: number,
  count = REVENUE_HISTORY_MONTHS,
): RevenueMonthSnapshot[] {
  const months: RevenueMonthSnapshot[] = []

  for (let i = 1; i <= count; i++) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const compareDate = new Date(now.getFullYear(), now.getMonth() - i - 1, 1)
    const monthKey = monthKeyFromDate(monthDate)
    const compareKey = monthKeyFromDate(compareDate)
    const amount = paidByMonth.get(monthKey) ?? 0
    const compareAmount = paidByMonth.get(compareKey) ?? 0
    const days = daysInCalendarMonth(monthDate.getFullYear(), monthDate.getMonth())
    const changePercent =
      compareAmount > 0 ? Math.round(((amount - compareAmount) / compareAmount) * 100) : null

    months.push({
      monthKey,
      label: formatHistoryMonthLabel(monthDate, now),
      amount,
      revPar: computePeriodRevPar(amount, roomCount, days),
      changePercent,
      compareLabel: formatHistoryMonthLabel(compareDate, now),
      compareAmount,
    })
  }

  return months
}

export function computeRevenueTrend(
  invoices: DbInvoice[],
  now: Date = new Date(),
  roomCount = 0,
): RevenueTrend {
  const thisKey = monthKeyFromDate(now)
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const lastKey = monthKeyFromDate(last)
  const prior = new Date(now.getFullYear(), now.getMonth() - 2, 1)
  const ytdPrefix = `${now.getFullYear()}-`

  const paidByMonth = sumPaidByMonth(invoices)
  const thisMonth = paidByMonth.get(thisKey) ?? 0
  const lastMonth = paidByMonth.get(lastKey) ?? 0
  const priorMonth = paidByMonth.get(monthKeyFromDate(prior)) ?? 0

  let ytd = 0
  for (const [key, amount] of paidByMonth) {
    if (key.startsWith(ytdPrefix) && key <= thisKey) ytd += amount
  }

  const historyMonths = buildHistoryMonths(paidByMonth, now, roomCount)

  const changePercent =
    lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null
  const lastMonthChangePercent =
    priorMonth > 0 ? Math.round(((lastMonth - priorMonth) / priorMonth) * 100) : null

  const mtdDays = Math.max(1, now.getDate())
  const lastMonthDays = daysInCalendarMonth(last.getFullYear(), last.getMonth())
  const ytdDays = daysYearToDate(now)

  return {
    thisMonth,
    lastMonth,
    priorMonth,
    ytd,
    thisMonthKey: thisKey,
    lastMonthKey: lastKey,
    thisMonthLabel: formatMonthLabel(now),
    lastMonthLabel: formatMonthLabel(last),
    priorMonthLabel: formatMonthLabel(prior),
    changePercent,
    lastMonthChangePercent,
    revPar: computePeriodRevPar(thisMonth, roomCount, mtdDays),
    lastMonthRevPar: computePeriodRevPar(lastMonth, roomCount, lastMonthDays),
    ytdRevPar: computePeriodRevPar(ytd, roomCount, ytdDays),
    historyMonths,
  }
}

export function computeOccupancySparkline(availability: Availability[]): number[] {
  return availability.map((day) => {
    const total = day.occupied + day.reserved + day.maintenance + day.available
    if (total <= 0) return 0
    return Math.round(((day.occupied + day.reserved) / total) * 100)
  })
}

export function computeRevenueSparkline(invoices: DbInvoice[], days = 14): number[] {
  const totals = Array.from({ length: days }, () => 0)
  const today = new Date()
  today.setHours(12, 0, 0, 0)

  for (let i = 0; i < days; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - (days - 1 - i))
    const key = d.toISOString().split('T')[0]
    for (const inv of invoices) {
      if (inv.payment_status !== 'paid') continue
      const date = (inv.paid_at ?? inv.issued_at)?.split('T')[0]
      if (date === key) totals[i] += inv.total_amount ?? 0
    }
  }

  return totals
}

export function getUpcomingBookings(reservations: Reservation[], limit = 5): Reservation[] {
  return reservations
    .filter((r) => isOpenBookingStatus(r.status))
    .sort((a, b) => new Date(a.checkInDate).getTime() - new Date(b.checkInDate).getTime())
    .slice(0, limit)
}

export function getTodayArrivals(
  reservations: Reservation[],
  today = new Date().toISOString().split('T')[0],
): Reservation[] {
  return reservations
    .filter(
      (r) =>
        r.checkInDate === today &&
        (ARRIVING_STATUSES as readonly string[]).includes(r.status),
    )
    .sort((a, b) => a.guestName.localeCompare(b.guestName))
}

export function getTodayDepartures(
  reservations: Reservation[],
  today = new Date().toISOString().split('T')[0],
): Reservation[] {
  return reservations
    .filter(
      (r) =>
        (DEPARTING_STATUSES as readonly string[]).includes(r.status) && r.checkOutDate === today,
    )
    .sort((a, b) => a.guestName.localeCompare(b.guestName))
}

export function computeBookingsSparkline(reservations: Reservation[], days = 14): number[] {
  const totals = Array.from({ length: days }, () => 0)
  const today = new Date()
  today.setHours(12, 0, 0, 0)

  for (let i = 0; i < days; i++) {
    const d = new Date(today)
    d.setDate(d.getDate() - (days - 1 - i))
    const key = d.toISOString().split('T')[0]
    totals[i] = reservations.filter(
      (r) => isOpenBookingStatus(r.status) && r.checkInDate <= key && r.checkOutDate > key,
    ).length
  }

  return totals
}

export function computeTodayOperations(
  reservations: Reservation[],
  today = new Date().toISOString().split('T')[0],
): TodayOperations {
  return {
    guestsInHouse: reservations.filter((r) => isOccupyingReservationStatus(r.status)).length,
    arrivalsToday: reservations.filter(
      (r) =>
        (ARRIVING_STATUSES as readonly string[]).includes(r.status) && r.checkInDate === today,
    ).length,
    departuresToday: reservations.filter(
      (r) =>
        (DEPARTING_STATUSES as readonly string[]).includes(r.status) && r.checkOutDate === today,
    ).length,
  }
}

export function computeChannelPerformance(reservations: Reservation[]): ChannelPerf[] {
  const active = filterMetricsEligible(reservations)
  const map = new Map<Reservation['source'], { bookings: number; revenue: number }>()

  for (const r of active) {
    const entry = map.get(r.source) ?? { bookings: 0, revenue: 0 }
    entry.bookings += 1
    entry.revenue += r.totalPrice
    map.set(r.source, entry)
  }

  return [...map.entries()]
    .map(([channel, v]) => ({ channel, bookings: v.bookings, revenue: v.revenue }))
    .sort((a, b) => b.revenue - a.revenue)
}

export function computeGraSummary(invoices: DbInvoice[]): GraSummary {
  const period = new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' })

  const subtotalSum = invoices.reduce((sum, inv) => sum + (inv.subtotal ?? 0), 0)
  const totalRevenue = invoices.reduce((sum, inv) => sum + (inv.total_amount ?? 0), 0)
  const totalTax = invoices.reduce(
    (sum, inv) =>
      sum +
      (inv.vat_amount ?? 0) +
      (inv.nhil_amount ?? 0) +
      (inv.getfund_amount ?? 0) +
      (inv.covid_levy_amount ?? 0) +
      (inv.elevy_amount ?? 0) +
      (inv.tourism_levy_amount ?? 0),
    0,
  )

  return {
    period,
    totalRevenue,
    totalTax,
    taxRate: subtotalSum > 0 ? totalTax / subtotalSum : 0,
    invoicesIssued: invoices.length,
    invoicesPaid: invoices.filter((inv) => inv.payment_status === 'paid').length,
    status: 'pending',
  }
}
