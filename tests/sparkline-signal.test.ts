import { describe, expect, it } from 'vitest'
import { sparklineHasSignal } from '@/components/dashboard/mini-sparkline'

describe('sparklineHasSignal', () => {
  it('rejects empty or single-point series', () => {
    expect(sparklineHasSignal(undefined)).toBe(false)
    expect(sparklineHasSignal([])).toBe(false)
    expect(sparklineHasSignal([5])).toBe(false)
  })

  it('rejects all-zero series', () => {
    expect(sparklineHasSignal([0, 0, 0, 0])).toBe(false)
  })

  it('accepts a series with at least one positive value', () => {
    expect(sparklineHasSignal([0, 0, 120, 40])).toBe(true)
  })
})
