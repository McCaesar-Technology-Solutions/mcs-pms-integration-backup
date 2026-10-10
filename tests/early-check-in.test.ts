import { describe, expect, it } from 'vitest'
import {
  earlyCheckInOccupiedError,
  earlyCheckInQuote,
  isEarlyCheckIn,
  pulledForwardInvoiceStart,
  roomStillOccupied,
} from '@/lib/reservations/early-check-in'

describe('early check-in', () => {
  it('blocks while a previous guest is still occupying the room', () => {
    expect(roomStillOccupied(['checked_in'])).toBe(true)
    expect(roomStillOccupied(['checkout_in_progress'])).toBe(true)
    expect(roomStillOccupied(['overstay', 'confirmed'])).toBe(true)
    expect(roomStillOccupied(['dispute_hold'])).toBe(true)
  })

  it('allows early check-in once the previous guest has checked out', () => {
    expect(roomStillOccupied(['checked_out'])).toBe(false)
    expect(roomStillOccupied(['confirmed'])).toBe(false)
    expect(roomStillOccupied([])).toBe(false)
  })

  it('pulls the stay to hotel today and charges extra nights at the nightly rate', () => {
    const quote = earlyCheckInQuote({
      bookedCheckIn: '2026-10-12',
      checkOut: '2026-10-15',
      hotelToday: '2026-10-10',
      rateType: 'nightly',
      nightlyRate: 200,
    })
    expect(quote).toEqual({
      effectiveCheckIn: '2026-10-10',
      extraNights: 2,
      previousTotal: 600,
      newTotal: 1000,
      addedAmount: 400,
    })
  })

  it('does not add nights when check-in is already hotel today', () => {
    expect(isEarlyCheckIn('2026-10-10', '2026-10-10')).toBe(false)
    expect(
      earlyCheckInQuote({
        bookedCheckIn: '2026-10-10',
        checkOut: '2026-10-12',
        hotelToday: '2026-10-10',
        rateType: 'nightly',
        nightlyRate: 200,
      }),
    ).toBeNull()
  })

  it('does not treat a late arrival as early', () => {
    expect(isEarlyCheckIn('2026-10-08', '2026-10-10')).toBe(false)
  })

  it('names the guest who must leave before early check-in', () => {
    expect(earlyCheckInOccupiedError('Ama Mensah')).toBe(
      'Ama Mensah is still in this room. Check them out before early check-in.',
    )
  })

  it('pulls an issued invoice start back to the new arrival', () => {
    expect(pulledForwardInvoiceStart('2026-10-12', '2026-10-10')).toBe('2026-10-10')
    expect(pulledForwardInvoiceStart('2026-10-10', '2026-10-10')).toBeNull()
    expect(pulledForwardInvoiceStart(null, '2026-10-10')).toBeNull()
  })
})