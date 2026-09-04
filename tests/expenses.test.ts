import { describe, expect, it } from 'vitest'
import { expenseSummary, type ExpenseRow } from '@/lib/expenses/summary'
import { managerNavigation, ownerNavigation } from '@/lib/navigation'
import { getHelpPack, rankHelpTopics } from '@/lib/help'

const sample: ExpenseRow[] = [
  {
    id: '1',
    category: 'utilities',
    description: 'ECG',
    amount: 100,
    expenseDate: '2026-09-01',
    vendor: null,
    paymentStatus: 'paid',
    createdAt: '2026-09-01T00:00:00Z',
  },
  {
    id: '2',
    category: 'supplies',
    description: 'Soap',
    amount: 40,
    expenseDate: '2026-09-02',
    vendor: 'Makola',
    paymentStatus: 'pending',
    createdAt: '2026-09-02T00:00:00Z',
  },
]

describe('expenseSummary', () => {
  it('totals paid and pending', () => {
    expect(expenseSummary(sample)).toEqual({
      total: 140,
      pending: 40,
      paid: 100,
      count: 2,
    })
  })
})

describe('expenses navigation', () => {
  it('lists Expenses for owner and manager', () => {
    expect(ownerNavigation.some((i) => i.href === '/owner/expenses')).toBe(true)
    expect(managerNavigation.some((i) => i.href === '/manager/expenses')).toBe(true)
  })
})

describe('manager expenses help', () => {
  it('includes expenses topic and ranks it for the expenses path', () => {
    const pack = getHelpPack('manager')
    expect(pack.topics.some((t) => t.id === 'expenses')).toBe(true)
    expect(rankHelpTopics(pack.topics, '/manager/expenses')[0]?.id).toBe('expenses')
  })

  it('includes owner expenses help for the owner path', () => {
    const pack = getHelpPack('owner')
    expect(pack.topics.some((t) => t.id === 'expenses')).toBe(true)
    expect(rankHelpTopics(pack.topics, '/owner/expenses')[0]?.id).toBe('expenses')
  })
})
