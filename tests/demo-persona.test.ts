import { describe, expect, it } from 'vitest'
import { isDemoPersona } from '@/lib/demo/constants'

describe('demo personas', () => {
  it('accepts staff and guest roles', () => {
    expect(isDemoPersona('owner')).toBe(true)
    expect(isDemoPersona('guest')).toBe(true)
    expect(isDemoPersona('admin')).toBe(false)
    expect(isDemoPersona(null)).toBe(false)
  })
})
