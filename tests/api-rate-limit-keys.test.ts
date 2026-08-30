import { createHash } from 'crypto'
import { describe, expect, it } from 'vitest'
import { hashedTokenRateKey, requestClientIp } from '@/lib/rate-limit'

describe('requestClientIp', () => {
  it('uses the first x-forwarded-for hop', () => {
    const request = new Request('https://example.com/api/ical/x', {
      headers: { 'x-forwarded-for': ' 203.0.113.9, 10.0.0.1 ' },
    })
    expect(requestClientIp(request)).toBe('203.0.113.9')
  })

  it('falls back to x-real-ip then unknown', () => {
    const real = new Request('https://example.com/', {
      headers: { 'x-real-ip': '198.51.100.2' },
    })
    expect(requestClientIp(real)).toBe('198.51.100.2')
    expect(requestClientIp(new Request('https://example.com/'))).toBe('unknown')
  })
})

describe('hashedTokenRateKey', () => {
  it('does not store the raw token', () => {
    const token = 'export-token-abcdefghijklmnopqrstuvwxyz'
    const key = hashedTokenRateKey('ical-export', token)
    expect(key).not.toContain(token)
    expect(key.startsWith('token:ical-export:')).toBe(true)
    const digest = createHash('sha256').update(token).digest('hex').slice(0, 24)
    expect(key).toBe(`token:ical-export:${digest}`)
  })
})
