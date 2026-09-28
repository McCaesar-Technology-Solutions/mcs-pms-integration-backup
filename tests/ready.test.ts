import { beforeEach, describe, expect, it, vi } from 'vitest'

const hotelsLimit = vi.hoisted(() => vi.fn())
const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/lib/demo/enabled', () => ({
  isDemoMode: () => false,
  validateDemoEnv: () => ({ ok: true }),
}))

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        limit: hotelsLimit,
      }),
    }),
    rpc,
  }),
}))

import { GET } from '@/app/api/ready/route'

describe('GET /api/ready', () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://x.supabase.co'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
    process.env.NEXT_PUBLIC_APP_URL = 'https://example.com'
    hotelsLimit.mockReset()
    hotelsLimit.mockResolvedValue({ error: null })
    rpc.mockReset()
    rpc.mockResolvedValue({ data: '099', error: null })
  })

  it('is ready when the schema revision matches', async () => {
    const res = await GET()
    expect(res.status).toBe(200)
    const body = (await res.json()) as { status: string; schema: string }
    expect(body.status).toBe('ready')
    expect(body.schema).toBe('099')
  })

  it('is not ready when migrations are behind', async () => {
    rpc.mockResolvedValue({ data: '097', error: null })
    const res = await GET()
    expect(res.status).toBe(503)
    const body = (await res.json()) as { status: string }
    expect(body.status).toBe('not_ready')
  })

  it('is not ready when the revision function is missing', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'function missing' } })
    const res = await GET()
    expect(res.status).toBe(503)
  })
})
