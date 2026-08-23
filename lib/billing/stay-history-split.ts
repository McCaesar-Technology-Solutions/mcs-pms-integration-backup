import { invoiceBalanceDue } from '@/lib/billing/invoice-payments'
import {
  billingPeriodLabel,
  indexStayPeriods,
  lifoShortenStayInvoices,
  waterfallAllocate,
} from '@/lib/billing/stay-periods'
import { roundMoney } from '@/lib/pricing/stay-totals'

export type StayHistoryDateEvent = {
  type: 'extend' | 'shorten'
  oldCheckOut: string
  newCheckOut: string
}

export type StayHistorySlice = {
  start: string
  end: string
  label: string
}

export function asStayHistoryIsoDate(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 10) return null
  const day = value.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null
}

export function parseStayHistoryAuditSummary(summary: string): StayHistoryDateEvent | null {
  const match = summary.match(
    /stay extended (\d{4}-\d{2}-\d{2})\s*(?:→|->)\s*(\d{4}-\d{2}-\d{2})/i,
  )
  if (!match?.[1] || !match[2]) return null
  return { type: 'extend', oldCheckOut: match[1], newCheckOut: match[2] }
}

function applyLifoEnds(
  slices: Array<{ start: string; end: string }>,
  newCheckOut: string,
): Array<{ start: string; end: string }> {
  return lifoShortenStayInvoices(slices, newCheckOut)
    .filter((row) => row.nights > 0)
    .map((row) => ({ start: row.start, end: row.end }))
}

/** Rebuild original stay + each extra-nights slice from logged extend/shorten dates. */
export function reconstructStaySlicesFromHistory(
  checkIn: string,
  checkOut: string,
  events: StayHistoryDateEvent[],
): StayHistorySlice[] {
  let slices: Array<{ start: string; end: string }> = []

  for (const event of events) {
    if (event.oldCheckOut >= event.newCheckOut && event.type === 'extend') continue

    if (event.type === 'extend') {
      if (slices.length === 0) {
        if (checkIn < event.oldCheckOut) {
          slices.push({ start: checkIn, end: event.oldCheckOut })
        }
      } else {
        const last = slices[slices.length - 1]!
        if (last.end > event.oldCheckOut) {
          slices = applyLifoEnds(slices, event.oldCheckOut)
        } else if (last.end < event.oldCheckOut) {
          slices.push({ start: last.end, end: event.oldCheckOut })
        }
      }
      const from = slices[slices.length - 1]?.end ?? event.oldCheckOut
      if (from < event.newCheckOut) {
        slices.push({ start: from, end: event.newCheckOut })
      }
      continue
    }

    if (slices.length === 0 && checkIn < event.newCheckOut) {
      slices = [{ start: checkIn, end: event.oldCheckOut > checkIn ? event.oldCheckOut : checkOut }]
    }
    slices = applyLifoEnds(slices, event.newCheckOut)
  }

  if (slices.length === 0) return []

  const last = slices[slices.length - 1]!
  if (checkOut < last.end) {
    slices = applyLifoEnds(slices, checkOut)
  } else if (checkOut > last.end) {
    slices.push({ start: last.end, end: checkOut })
  }

  const indexed = indexStayPeriods(slices.filter((slice) => slice.start < slice.end))
  return indexed.map((period) => ({
    start: period.start,
    end: period.end,
    label: billingPeriodLabel(period),
  }))
}

export function stayInvoicesNeedHistorySplit(
  existing: Array<{
    billing_period_start?: string | null
    billing_period_end?: string | null
  }>,
  slices: StayHistorySlice[],
): boolean {
  if (slices.length < 2) return false
  const starts = [
    ...new Set(
      existing
        .map((row) => row.billing_period_start)
        .filter((start): start is string => Boolean(start)),
    ),
  ]
  if (starts.length >= 2) return false
  return true
}

/** Apply money already collected to the oldest slice first; leftover stays as credit on Stay. */
export function allocatePaidAcrossHistorySlices(totals: number[], paidPool: number): number[] {
  const allocated = waterfallAllocate(totals, paidPool)
  const assigned = roundMoney(allocated.reduce((sum, value) => sum + value, 0))
  const extra = roundMoney(Math.max(0, paidPool) - assigned)
  if (extra > 0.009 && allocated.length > 0) {
    allocated[0] = roundMoney(allocated[0]! + extra)
  }
  return allocated
}

export function historySliceBalance(total: number, paid: number): number {
  return invoiceBalanceDue(total, paid)
}
