import { describe, expect, it } from 'vitest'
import {
  checkoutNoticeDepartureDate,
  checkoutNoticeLead,
} from '@/lib/cron/checkout-notice'
import { renderCheckoutApproaching, renderGuestCheckoutNotice } from '@/lib/notifications/catalog'

describe('checkout SMS windows', () => {
  it('sends the eve notice from noon until midnight', () => {
    expect(checkoutNoticeLead(12 * 60)).toBe('eve')
    expect(checkoutNoticeLead(23 * 60)).toBe('eve')
    expect(checkoutNoticeDepartureDate('2026-10-10', 'eve')).toBe('2026-10-11')
  })

  it('sends the morning notice from 6:00 AM until noon', () => {
    expect(checkoutNoticeLead(6 * 60)).toBe('morning')
    expect(checkoutNoticeLead(11 * 60 + 59)).toBe('morning')
    expect(checkoutNoticeDepartureDate('2026-10-10', 'morning')).toBe('2026-10-10')
  })

  it('stays quiet before 6:00 AM', () => {
    expect(checkoutNoticeLead(5 * 60)).toBeNull()
  })

  it('tells the guest checkout is noon and that they can extend', () => {
    const eve = renderGuestCheckoutNotice(
      {
        guestId: null,
        phone: '0240000000',
        guestName: 'Ama',
        roomNumber: '4',
        lead: 'eve',
      },
      'MOJO',
    )
    expect(eve.smsBody).toContain('12:00 PM tomorrow')
    expect(eve.smsBody).toContain('contact the manager or receptionist')

    const morning = renderGuestCheckoutNotice(
      {
        guestId: null,
        phone: '0240000000',
        guestName: 'Ama',
        roomNumber: '4',
        lead: 'morning',
      },
      'MOJO',
    )
    expect(morning.smsBody).toContain('12:00 PM today')
  })

  it('alerts the front desk that checkout is getting close', () => {
    const sms = renderCheckoutApproaching({
      guestName: 'Ama',
      roomNumber: '4',
      lead: 'eve',
    })
    expect(sms.smsBody).toContain('Checkout getting close')
    expect(sms.smsBody).toContain('tomorrow at 12:00 PM')
  })
})
