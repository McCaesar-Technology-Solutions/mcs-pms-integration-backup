import { describe, expect, it } from 'vitest'
import {
  allocatePaidAcrossHistorySlices,
  parseStayHistoryAuditSummary,
  reconstructStaySlicesFromHistory,
  stayInvoicesNeedHistorySplit,
} from '@/lib/billing/stay-history-split'

describe('reconstructStaySlicesFromHistory', () => {
  it('splits one pre-go-live extension into Stay + Extension', () => {
    const slices = reconstructStaySlicesFromHistory('2026-06-01', '2026-06-20', [
      { type: 'extend', oldCheckOut: '2026-06-10', newCheckOut: '2026-06-20' },
    ])
    expect(slices.map((slice) => [slice.label, slice.start, slice.end])).toEqual([
      ['Stay', '2026-06-01', '2026-06-10'],
      ['Extension 1 of 1', '2026-06-10', '2026-06-20'],
    ])
  })

  it('keeps two extensions as unique slices', () => {
    const slices = reconstructStaySlicesFromHistory('2026-06-01', '2026-06-22', [
      { type: 'extend', oldCheckOut: '2026-06-10', newCheckOut: '2026-06-16' },
      { type: 'extend', oldCheckOut: '2026-06-16', newCheckOut: '2026-06-22' },
    ])
    expect(slices).toHaveLength(3)
    expect(slices[2]).toMatchObject({
      label: 'Extension 2 of 2',
      start: '2026-06-16',
      end: '2026-06-22',
    })
  })

  it('applies a later shorten to the latest extension', () => {
    const slices = reconstructStaySlicesFromHistory('2026-06-01', '2026-06-17', [
      { type: 'extend', oldCheckOut: '2026-06-10', newCheckOut: '2026-06-20' },
      { type: 'shorten', oldCheckOut: '2026-06-20', newCheckOut: '2026-06-17' },
    ])
    expect(slices.map((slice) => [slice.start, slice.end])).toEqual([
      ['2026-06-01', '2026-06-10'],
      ['2026-06-10', '2026-06-17'],
    ])
  })

  it('returns nothing without history', () => {
    expect(reconstructStaySlicesFromHistory('2026-06-01', '2026-06-10', [])).toEqual([])
  })
})

describe('stayInvoicesNeedHistorySplit', () => {
  it('is needed when one invoice covers the stay and history has two slices', () => {
    expect(
      stayInvoicesNeedHistorySplit(
        [{ billing_period_start: '2026-06-01', billing_period_end: '2026-06-20' }],
        [
          { start: '2026-06-01', end: '2026-06-10', label: 'Stay' },
          { start: '2026-06-10', end: '2026-06-20', label: 'Extension 1 of 1' },
        ],
      ),
    ).toBe(true)
  })

  it('skips stays that already have unique invoices', () => {
    expect(
      stayInvoicesNeedHistorySplit(
        [
          { billing_period_start: '2026-06-01', billing_period_end: '2026-06-10' },
          { billing_period_start: '2026-06-10', billing_period_end: '2026-06-20' },
        ],
        [
          { start: '2026-06-01', end: '2026-06-10', label: 'Stay' },
          { start: '2026-06-10', end: '2026-06-20', label: 'Extension 1 of 1' },
        ],
      ),
    ).toBe(false)
  })
})

describe('allocatePaidAcrossHistorySlices', () => {
  it('pays the original stay first and keeps leftover as credit there', () => {
    expect(allocatePaidAcrossHistorySlices([300, 200], 350)).toEqual([300, 50])
    expect(allocatePaidAcrossHistorySlices([300, 200], 600)).toEqual([400, 200])
  })
})

describe('parseStayHistoryAuditSummary', () => {
  it('reads the extend audit line', () => {
    expect(
      parseStayHistoryAuditSummary('Ama Boateng: stay extended 2026-06-10 → 2026-06-20'),
    ).toEqual({
      type: 'extend',
      oldCheckOut: '2026-06-10',
      newCheckOut: '2026-06-20',
    })
  })
})
