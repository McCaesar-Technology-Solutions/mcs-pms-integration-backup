import { afterEach, describe, expect, it, vi } from 'vitest'

describe('authorizeWebsiteSync fail-closed', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('rejects when WEBSITE_SYNC_SECRET is absent', async () => {
    vi.stubEnv('WEBSITE_SYNC_SECRET', '')
    const { authorizeWebsiteSync } = await import('@/lib/website/authorize')
    const ok = authorizeWebsiteSync(
      new Request('http://pms.test/api/website/quotes', {
        headers: { authorization: 'Bearer anything-at-least-16' },
      }),
    )
    expect(ok).toBe(false)
  })

  it('rejects when secret is shorter than 16 characters', async () => {
    vi.stubEnv('WEBSITE_SYNC_SECRET', 'short-secret')
    const { authorizeWebsiteSync } = await import('@/lib/website/authorize')
    const ok = authorizeWebsiteSync(
      new Request('http://pms.test/api/website/quotes', {
        headers: { authorization: 'Bearer short-secret' },
      }),
    )
    expect(ok).toBe(false)
  })

  it('accepts only an exact Bearer match when secret is configured', async () => {
    vi.stubEnv('WEBSITE_SYNC_SECRET', 'website-sync-secret-16')
    const { authorizeWebsiteSync } = await import('@/lib/website/authorize')
    expect(
      authorizeWebsiteSync(
        new Request('http://pms.test/api/website/quotes', {
          headers: { authorization: 'Bearer website-sync-secret-16' },
        }),
      ),
    ).toBe(true)
    expect(
      authorizeWebsiteSync(
        new Request('http://pms.test/api/website/quotes', {
          headers: { authorization: 'Bearer wrong-sync-secret-16' },
        }),
      ),
    ).toBe(false)
  })
})
