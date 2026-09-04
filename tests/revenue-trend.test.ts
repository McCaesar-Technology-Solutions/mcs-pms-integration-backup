import { describe, expect, it } from 'vitest'
import {
  computePeriodRevPar,
  computeRevenueTrend,
  parseRevenuePeriod,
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

describe('parseRevenuePeriod', () => {
  it('defaults unknown values to mtd', () => {
    expect(parseRevenuePeriod(undefined)).toBe('mtd')
    expect(parseRevenuePeriod('nope')).toBe('mtd')
    expect(parseRevenuePeriod('ytd')).toBe('ytd')
    expect(parseRevenuePeriod('last_month')).toBe('last_month')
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

  it('sums MTD, last month, prior month, and YTD with month names', () => {
    const trend = computeRevenueTrend(invoices, midSeptember, 10)

    expect(trend.thisMonth).toBe(1500)
    expect(trend.lastMonth).toBe(800)
    expect(trend.priorMonth).toBe(200)
    expect(trend.ytd).toBe(2500)
    expect(trend.thisMonthLabel).toBe('September')
    expect(trend.lastMonthLabel).toBe('August')
    expect(trend.priorMonthLabel).toBe('July')
    expect(trend.changePercent).toBe(88)
    expect(trend.lastMonthChangePercent).toBe(300)
  })

  it('computes MTD, full-month, and YTD RevPAR', () => {
    const trend = computeRevenueTrend(invoices, midSeptember, 10)
    // MTD: 1500 / (10 × 15) = 10
    expect(trend.revPar).toBe(10)
    // August has 31 days: 800 / (10 × 31) = 3
    expect(trend.lastMonthRevPar).toBe(3)
    // YTD days Jan 1 → Sep 15 = 258; 2500 / (10 × 258) ≈ 1
    expect(trend.ytdRevPar).toBe(1)
  })

  it('returns null changePercent when last month has no paid revenue', () => {
    const trend = computeRevenueTrend(
      [paidInvoice({ id: 'a', total_amount: 400, paid_at: '2026-09-02T10:00:00Z' })],
      midSeptember,
    )

    expect(trend.thisMonth).toBe(400)
    expect(trend.lastMonth).toBe(0)
    expect(trend.changePercent).toBeNull()
    expect(trend.lastMonthLabel).toBe('August')
  })

  it('rolls last-month label across the year boundary', () => {
    const midJanuary = new Date(2027, 0, 10, 12, 0, 0)
    const trend = computeRevenueTrend(
      [
        paidInvoice({ id: 'a', total_amount: 100, paid_at: '2027-01-05T10:00:00Z' }),
        paidInvoice({ id: 'b', total_amount: 50, paid_at: '2026-12-28T10:00:00Z' }),
      ],
      midJanuary,
    )

    expect(trend.thisMonthLabel).toBe('January')
    expect(trend.lastMonthLabel).toBe('December')
    expect(trend.priorMonthLabel).toBe('November')
    expect(trend.thisMonth).toBe(100)
    expect(trend.lastMonth).toBe(50)
    expect(trend.ytd).toBe(100)
  })
})
