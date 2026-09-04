import { describe, expect, it } from 'vitest'
import {
  computePeriodRevPar,
  computeRevenueTrend,
  listRevenueHistoryMonthKeys,
  REVENUE_HISTORY_MONTHS,
  resolveRevenueMonthSelection,
} from '@/lib/data/overview'
import { formatMonthLabel } from '@/lib/dates/ops-date'
import type { DbInvoice } from '@/types'

function paidInvoice(overrides: Partial<DbInvoice> & Pick<DbInvoice, 'id' | 'total_amount'>): DbInvoice {
  return {
    hotel_id: 'h1',
    reservation_id: null,
    guest_id: null,
    guest_name: 'Guest',
    invoice_number: null,
    subtotal: overrides.total_amount,
    vat_amount: null,
    nhil_amount: null,
    getfund_amount: null,
    covid_levy_amount: null,
    elevy_amount: null,
    payment_method: 'cash',
    payment_status: 'paid',
    amount_paid: overrides.total_amount,
    issued_at: overrides.paid_at ?? '2026-09-01T12:00:00Z',
    due_at: null,
    paid_at: '2026-09-01T12:00:00Z',
    ...overrides,
  }
}

describe('formatMonthLabel', () => {
  it('returns the full calendar month name', () => {
    expect(formatMonthLabel(new Date(2026, 7, 1))).toBe('August')
    expect(formatMonthLabel(new Date(2026, 8, 15))).toBe('September')
  })
})

describe('month-primary requirement lock', () => {
  const midSeptember = new Date(2026, 8, 15, 12, 0, 0)

  it('defaults to the current month as primary', () => {
    const resolved = resolveRevenueMonthSelection(undefined, midSeptember)
    expect(resolved.isCurrent).toBe(true)
    expect(resolved.monthKey).toBe('2026-09')
  })

  it('treats the current month key as primary, not history', () => {
    expect(resolveRevenueMonthSelection('2026-09', midSeptember)).toEqual({
      monthKey: '2026-09',
      isCurrent: true,
      normalized: false,
    })
  })

  it('lists prior months only — never the live current month', () => {
    const keys = listRevenueHistoryMonthKeys(midSeptember)
    expect(keys).toHaveLength(REVENUE_HISTORY_MONTHS)
    expect(keys[0]).toBe('2026-08')
    expect(keys).not.toContain('2026-09')
    expect(keys.at(-1)).toBe('2025-09')
  })

  it('resets outside the history window or future keys to the live month', () => {
    expect(resolveRevenueMonthSelection('2025-08', midSeptember).isCurrent).toBe(true)
    expect(resolveRevenueMonthSelection('2026-10', midSeptember).monthKey).toBe('2026-09')
  })

  it('demotes YTD to current (Analytics owns YTD, not Overview)', () => {
    const resolved = resolveRevenueMonthSelection('ytd', midSeptember)
    expect(resolved).toMatchObject({ monthKey: '2026-09', isCurrent: true, normalized: true })
  })

  it('treats an explicit current-month ?period= as live primary (URL should strip on mount)', () => {
    // Client mount always syncMonthInUrl(currentKey) → deletes period.
    // Resolve must keep this as isCurrent so Oct rollover with a leftover
    // ?period=2026-09 is the only sticky case we guard against via strip-on-live.
    const inSeptember = resolveRevenueMonthSelection('2026-09', midSeptember)
    expect(inSeptember.isCurrent).toBe(true)
    const midOctober = new Date(2026, 9, 2, 12, 0, 0)
    // After rollover without strip, same param would be history — strip prevents that path.
    expect(resolveRevenueMonthSelection('2026-09', midOctober).isCurrent).toBe(false)
  })

  it('keeps an in-window YYYY-MM bookmark after month rollover', () => {
    const midOctober = new Date(2026, 9, 2, 12, 0, 0)
    expect(resolveRevenueMonthSelection('2026-08', midOctober).isCurrent).toBe(false)
    expect(resolveRevenueMonthSelection(undefined, midOctober).monthKey).toBe('2026-10')
  })
})

describe('resolveRevenueMonthSelection', () => {
  const midSeptember = new Date(2026, 8, 15, 12, 0, 0)

  it('defaults to the current month', () => {
    const resolved = resolveRevenueMonthSelection(undefined, midSeptember)
    expect(resolved).toEqual({
      monthKey: '2026-09',
      isCurrent: true,
      normalized: false,
    })
  })

  it('maps legacy last_month to prior YYYY-MM', () => {
    const resolved = resolveRevenueMonthSelection('last_month', midSeptember)
    expect(resolved).toEqual({
      monthKey: '2026-08',
      isCurrent: false,
      normalized: true,
    })
  })

  it('demotes ytd and mtd aliases to the current month', () => {
    expect(resolveRevenueMonthSelection('ytd', midSeptember).monthKey).toBe('2026-09')
    expect(resolveRevenueMonthSelection('mtd', midSeptember)).toMatchObject({
      monthKey: '2026-09',
      isCurrent: true,
      normalized: true,
    })
  })

  it('accepts any of the last 12 prior months and rejects future or older keys', () => {
    expect(resolveRevenueMonthSelection('2026-08', midSeptember)).toEqual({
      monthKey: '2026-08',
      isCurrent: false,
      normalized: false,
    })
    expect(resolveRevenueMonthSelection('2026-07', midSeptember)).toEqual({
      monthKey: '2026-07',
      isCurrent: false,
      normalized: false,
    })
    expect(resolveRevenueMonthSelection('2025-08', midSeptember)).toEqual({
      monthKey: '2026-09',
      isCurrent: true,
      normalized: true,
    })
    expect(resolveRevenueMonthSelection('2026-10', midSeptember)).toEqual({
      monthKey: '2026-09',
      isCurrent: true,
      normalized: true,
    })
  })

  it('keeps in-window history after the calendar month advances', () => {
    const midOctober = new Date(2026, 9, 2, 12, 0, 0)
    expect(resolveRevenueMonthSelection('2026-08', midOctober)).toEqual({
      monthKey: '2026-08',
      isCurrent: false,
      normalized: false,
    })
    expect(resolveRevenueMonthSelection('last_month', midOctober).monthKey).toBe('2026-09')
  })
})

describe('computePeriodRevPar', () => {
  it('divides by rooms × days', () => {
    expect(computePeriodRevPar(1500, 10, 15)).toBe(10)
    expect(computePeriodRevPar(0, 10, 15)).toBe(0)
  })
})

describe('computeRevenueTrend', () => {
  const midSeptember = new Date(2026, 8, 15, 12, 0, 0)

  const invoices = [
    paidInvoice({ id: 'a', total_amount: 1000, paid_at: '2026-09-05T10:00:00Z' }),
    paidInvoice({ id: 'b', total_amount: 500, paid_at: '2026-09-12T10:00:00Z' }),
    paidInvoice({ id: 'c', total_amount: 800, paid_at: '2026-08-20T10:00:00Z' }),
    paidInvoice({ id: 'd', total_amount: 200, paid_at: '2026-07-10T10:00:00Z' }),
    paidInvoice({ id: 'e', total_amount: 50, paid_at: '2025-12-01T10:00:00Z' }),
    paidInvoice({
      id: 'f',
      total_amount: 99,
      payment_status: 'unpaid',
      paid_at: null,
      issued_at: '2026-09-01T10:00:00Z',
    }),
  ]

  it('sums MTD, last month, prior month, and YTD with month keys', () => {
    const trend = computeRevenueTrend(invoices, midSeptember, 10)

    expect(trend.thisMonth).toBe(1500)
    expect(trend.lastMonth).toBe(800)
    expect(trend.priorMonth).toBe(200)
    expect(trend.ytd).toBe(2500)
    expect(trend.thisMonthKey).toBe('2026-09')
    expect(trend.lastMonthKey).toBe('2026-08')
    expect(trend.thisMonthLabel).toBe('September')
    expect(trend.lastMonthLabel).toBe('August')
    expect(trend.priorMonthLabel).toBe('July')
    expect(trend.changePercent).toBe(88)
    expect(trend.lastMonthChangePercent).toBe(300)
  })

  it('builds a 12-month history list excluding the current month', () => {
    const trend = computeRevenueTrend(invoices, midSeptember, 10)
    expect(trend.historyMonths).toHaveLength(12)
    expect(trend.historyMonths[0]).toMatchObject({
      monthKey: '2026-08',
      label: 'August',
      amount: 800,
    })
    expect(trend.historyMonths[1]).toMatchObject({
      monthKey: '2026-07',
      label: 'July',
      amount: 200,
    })
    const dec = trend.historyMonths.find((m) => m.monthKey === '2025-12')
    expect(dec).toMatchObject({
      label: 'December 2025',
      amount: 50,
    })
    expect(trend.historyMonths.some((m) => m.monthKey === '2026-09')).toBe(false)
  })

  it('computes MTD, full-month, and YTD RevPAR', () => {
    const trend = computeRevenueTrend(invoices, midSeptember, 10)
    expect(trend.revPar).toBe(10)
    expect(trend.lastMonthRevPar).toBe(3)
    expect(trend.ytdRevPar).toBe(1)
  })

  it('rolls last-month key across the year boundary', () => {
    const midJanuary = new Date(2027, 0, 10, 12, 0, 0)
    const trend = computeRevenueTrend(
      [
        paidInvoice({ id: 'a', total_amount: 100, paid_at: '2027-01-05T10:00:00Z' }),
        paidInvoice({ id: 'b', total_amount: 50, paid_at: '2026-12-28T10:00:00Z' }),
      ],
      midJanuary,
    )

    expect(trend.thisMonthKey).toBe('2027-01')
    expect(trend.lastMonthKey).toBe('2026-12')
    expect(trend.thisMonthLabel).toBe('January')
    expect(trend.lastMonthLabel).toBe('December')
    expect(trend.historyMonths[0]?.monthKey).toBe('2026-12')
  })
})
