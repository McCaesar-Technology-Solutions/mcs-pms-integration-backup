import { describe, expect, it } from 'vitest'
import { isEarlyCheckIn, roomStillOccupied } from '@/lib/reservations/early-check-in'
import {
  isLateCheckIn,
  lateCheckInEndedError,
  lateCheckInOccupiedError,
  lateCheckInQuote,
  pushedForwardInvoiceStart,
} from '@/lib/reservations/late-check-in'

describe('late check-in', () => {
  it('treats a booked arrival before hotel today as late', () => {
    expect(isLateCheckIn('2026-10-08', '2026-10-10')).toBe(true)
    expect(isEarlyCheckIn('2026-10-08', '2026-10-10')).toBe(false)
  })

  it('does not treat same-day arrival as late', () => {
    expect(isLateCheckIn('2026-10-10', '2026-10-10')).toBe(false)
    expect(
      lateCheckInQuote({
        bookedCheckIn: '2026-10-10',
        checkOut: '2026-10-13',
        hotelToday: '2026-10-10',
        rateType: 'nightly',
        nightlyRate: 200,
      }),
    ).toBeNull()
  })

  it('pulls the stay to hotel today and drops missed nights at the nightly rate', () => {
    const quote = lateCheckInQuote({
      bookedCheckIn: '2026-10-08',
      checkOut: '2026-10-13',
      hotelToday: '2026-10-10',
      rateType: 'nightly',
      nightlyRate: 200,
    })
    expect(quote).toEqual({
      effectiveCheckIn: '2026-10-10',
      droppedNights: 2,
      previousTotal: 1000,
      newTotal: 600,
      removedAmount: 400,
    })
  })

  it('returns null when the stay window has already ended', () => {
    expect(
      lateCheckInQuote({
        bookedCheckIn: '2026-10-08',
        checkOut: '2026-10-10',
        hotelToday: '2026-10-10',
        rateType: 'nightly',
        nightlyRate: 200,
      }),
    ).toBeNull()
    expect(lateCheckInEndedError('2026-10-10')).toBe(
      'This booking ended on 2026-10-10. Make a new reservation.',
    )
  })

  it('blocks while another guest is still occupying the room', () => {
    expect(roomStillOccupied(['checked_in'])).toBe(true)
    expect(roomStillOccupied(['checked_out'])).toBe(false)
    expect(lateCheckInOccupiedError('Ama Mensah')).toBe(
      'Ama Mensah is still in this room. Check them out before check-in.',
    )
  })

  it('still quotes a past arrival with remaining nights (enrollment must skip this path)', () => {
    expect(
      lateCheckInQuote({
        bookedCheckIn: '2026-08-01',
        checkOut: '2026-08-20',
        hotelToday: '2026-08-12',
        rateType: 'nightly',
        nightlyRate: 200,
      }),
    ).not.toBeNull()
  })

  it('pushes an issued invoice start forward to the new arrival', () => {
    expect(pushedForwardInvoiceStart('2026-10-08', '2026-10-10')).toBe('2026-10-10')
    expect(pushedForwardInvoiceStart('2026-10-10', '2026-10-10')).toBeNull()
    expect(pushedForwardInvoiceStart('2026-10-11', '2026-10-10')).toBeNull()
    expect(pushedForwardInvoiceStart(null, '2026-10-10')).toBeNull()
  })
})
