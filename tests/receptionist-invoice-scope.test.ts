import { describe, expect, it } from 'vitest'
import {
  limitInvoicesForReceptionist,
  pickLatestIssuedInvoice,
} from '@/lib/billing/receptionist-invoice-scope'

describe('pickLatestIssuedInvoice', () => {
  const rows = [
    { id: 'a', issued_at: '2026-09-01T00:00:00Z' },
    { id: 'b', issued_at: '2026-09-28T00:00:00Z' },
    { id: 'c', issued_at: '2026-09-10T00:00:00Z' },
  ]

  it('keeps the newest issued invoice', () => {
    expect(pickLatestIssuedInvoice(rows)?.id).toBe('b')
  })

  it('breaks ties on id descending', () => {
    expect(
      pickLatestIssuedInvoice([
        { id: 'm', issued_at: '2026-09-28T00:00:00Z' },
        { id: 'z', issued_at: '2026-09-28T00:00:00Z' },
      ])?.id,
    ).toBe('z')
  })

  it('treats a missing issued time as older', () => {
    expect(
      pickLatestIssuedInvoice([
        { id: 'new', issued_at: null },
        { id: 'dated', issued_at: '2026-01-01T00:00:00Z' },
      ])?.id,
    ).toBe('dated')
  })
})

describe('limitInvoicesForReceptionist', () => {
  const rows = [
    { id: 'old' },
    { id: 'new' },
  ]

  it('returns every invoice for a manager', () => {
    expect(limitInvoicesForReceptionist('manager', rows, 'new').map((row) => row.id)).toEqual([
      'old',
      'new',
    ])
  })

  it('returns only the latest invoice for a receptionist', () => {
    expect(limitInvoicesForReceptionist('receptionist', rows, 'new')).toEqual([{ id: 'new' }])
  })

  it('returns nothing when the hotel has no invoice', () => {
    expect(limitInvoicesForReceptionist('receptionist', rows, null)).toEqual([])
  })
})
