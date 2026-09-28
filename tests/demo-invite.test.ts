import { afterEach, describe, expect, it } from 'vitest'
import { mintDemoInvite, verifyDemoInvite } from '@/lib/demo/invite-core.mjs'
import { demoInviteSecret, readDemoAccess } from '@/lib/demo/invite'

const SECRET = 'demo-invite-secret-value'

describe('demo invites', () => {
  const previous = process.env.DEMO_INVITE_SECRET

  afterEach(() => {
    if (previous === undefined) delete process.env.DEMO_INVITE_SECRET
    else process.env.DEMO_INVITE_SECRET = previous
  })

  it('accepts a signed link until it expires', async () => {
    const now = 1_700_000_000
    const minted = await mintDemoInvite(SECRET, 7, now)
    const ok = await verifyDemoInvite(minted.token, SECRET, now + 60)
    expect(ok.ok).toBe(true)
    if (ok.ok) expect(ok.maxAge).toBe(7 * 86_400 - 60)

    const expired = await verifyDemoInvite(minted.token, SECRET, minted.exp)
    expect(expired).toEqual({ ok: false, reason: 'expired' })
  })

  it('rejects a tampered link and a short secret', async () => {
    const minted = await mintDemoInvite(SECRET, 2, 1_700_000_000)
    const flipped = `${minted.token.slice(0, -1)}${minted.token.endsWith('a') ? 'b' : 'a'}`
    expect(await verifyDemoInvite(flipped, SECRET, 1_700_000_000)).toEqual({
      ok: false,
      reason: 'invalid',
    })
    expect(await verifyDemoInvite(minted.token, 'too-short', 1_700_000_000)).toEqual({
      ok: false,
      reason: 'invalid',
    })
  })

  it('fails closed when the server secret is missing', async () => {
    delete process.env.DEMO_INVITE_SECRET
    expect(demoInviteSecret()).toBe('')
    const minted = await mintDemoInvite(SECRET, 1, 1_700_000_000)
    expect(await readDemoAccess(minted.token)).toEqual({ ok: false, reason: 'invalid' })
  })
})