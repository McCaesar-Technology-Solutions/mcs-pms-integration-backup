import { describe, expect, it } from 'vitest'
import {
  EMERGENCY_GAP_MAX_NIGHTS,
  defaultEmergencyGapCheckOut,
  maxEmergencyGapCheckOut,
  resolveEmergencyGapCheckOut,
} from '@/lib/reservations/emergency-gap'

describe('resolveEmergencyGapCheckOut', () => {
  const today = '2026-09-05'

  it('defaults to tomorrow', () => {
    expect(defaultEmergencyGapCheckOut(today)).toBe('2026-09-06')
    expect(resolveEmergencyGapCheckOut(today, undefined)).toEqual({
      ok: true,
      checkOut: '2026-09-06',
    })
  })

  it('allows up to max nights', () => {
    expect(maxEmergencyGapCheckOut(today)).toBe(`2026-09-${5 + EMERGENCY_GAP_MAX_NIGHTS}`)
    expect(resolveEmergencyGapCheckOut(today, maxEmergencyGapCheckOut(today))).toEqual({
      ok: true,
      checkOut: maxEmergencyGapCheckOut(today),
    })
  })

  it('rejects same-day and beyond max', () => {
    expect(resolveEmergencyGapCheckOut(today, today).ok).toBe(false)
    expect(resolveEmergencyGapCheckOut(today, '2026-09-20').ok).toBe(false)
  })
})
