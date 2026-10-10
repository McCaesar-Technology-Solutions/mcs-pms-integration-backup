import { describe, expect, it } from 'vitest'
import { checkoutNoticeLead } from '@/lib/cron/checkout-notice'
import { renderGuestCheckoutNotice } from '@/lib/notifications/catalog'

describe('checkout SMS windows', () => {
  it('sends the 12-hour notice from midnight until 9:00 AM', () => {
    expect(checkoutNoticeLead(0)).toBe(12)
    expect(checkoutNoticeLead(8 * 60 + 59)).toBe(12)
  })

  it('sends the 3-hour notice from 9:00 AM until noon', () => {
    expect(checkoutNoticeLead(9 * 60)).toBe(3)
    expect(checkoutNoticeLead(11 * 60 + 59)).toBe(3)
  })

  it('stays quiet after checkout and before midnight', () => {
    expect(checkoutNoticeLead(12 * 60)).toBeNull()
    expect(checkoutNoticeLead(15 * 60)).toBeNull()
  })

  it('names 12:00 PM and the lead in the SMS', () => {
    const twelve = renderGuestCheckoutNotice(
      {
        guestId: null,
        phone: '0240000000',
        guestName: 'Ama',
        roomNumber: '4',
        leadHours: 12,
      },
      'MOJO',
    )
    expect(twelve.smsBody).toContain('12:00 PM')
    expect(twelve.smsBody).toContain('12 hours')

    const three = renderGuestCheckoutNotice(
      {
        guestId: null,
        phone: '0240000000',
        guestName: 'Ama',
        roomNumber: '4',
        leadHours: 3,
      },
      'MOJO',
    )
    expect(three.smsBody).toContain('3 hours')
  })
})
