import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import {
  smsGuestEnterUrl,
  smsInviteUrl,
  smsLine,
  smsRoom,
  smsShortDate,
  smsTruncate,
  smsUrl,
} from '@/lib/notifications/sms-format'

describe('sms-format', () => {
  const prev = process.env.NEXT_PUBLIC_APP_URL

  beforeEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = 'https://mcs-pms.vercel.app'
  })

  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = prev
  })

  it('keeps the full https URL', () => {
    expect(smsUrl('/guest')).toBe('https://mcs-pms.vercel.app/guest')
  })

  it('builds guest enter links', () => {
    expect(smsGuestEnterUrl('abc-123')).toBe(
      'https://mcs-pms.vercel.app/guest/enter?t=abc-123',
    )
  })

  it('builds invite links', () => {
    expect(smsInviteUrl('tok')).toBe('https://mcs-pms.vercel.app/accept-invite?t=tok')
  })

  it('formats full dates with year', () => {
    expect(smsShortDate('2026-06-26')).toBe('26 Jun 2026')
  })

  it('formats room as Room N', () => {
    expect(smsRoom('4')).toBe('Room 4')
    expect(smsRoom(null)).toBe('Room TBC')
  })

  it('truncates long text', () => {
    expect(smsTruncate('hello world', 8)).toBe('hello w…')
  })

  it('joins parts onto separate lines', () => {
    expect(smsLine('MOJO: Welcome Ivan', null, 'Guest portal:')).toBe(
      'MOJO: Welcome Ivan\nGuest portal:',
    )
  })
})
