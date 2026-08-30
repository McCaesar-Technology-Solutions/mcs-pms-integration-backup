import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { buildGuestCheckedOutSms } from '@/lib/notifications/stays'

describe('buildGuestCheckedOutSms', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL

  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://mcs-pms.vercel.app'
  })

  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = prev
  })

  it('includes the follow page URL when a slug path is present', () => {
    const body = buildGuestCheckedOutSms({
      guestName: 'Ama',
      totalGhs: 450,
      paid: true,
      followPath: '/follow/mojo-main',
    })

    expect(body).toContain('MOJO: Thank you Ama!')
    expect(body).toContain('Follow us and leave a Google review:')
    expect(body).toContain('https://mcs-pms.vercel.app/follow/mojo-main')
  })

  it('omits the follow line when there is no slug', () => {
    const body = buildGuestCheckedOutSms({
      guestName: 'Kojo',
      totalGhs: 100,
      paid: true,
    })

    expect(body).toContain('Thank you Kojo')
    expect(body).not.toContain('Follow us')
    expect(body).not.toContain('/follow/')
  })
})
