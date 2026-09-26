import { describe, expect, it } from 'vitest'
import { requireAuditReason } from '@/lib/audit/reason'

describe('requireAuditReason', () => {
  it('rejects a blank or tiny reason', () => {
    expect(requireAuditReason('  ').ok).toBe(false)
    expect(requireAuditReason('ok').ok).toBe(false)
  })

  it('keeps a trimmed reason', () => {
    const parsed = requireAuditReason('  Guest paid cash at the desk  ')
    expect(parsed).toEqual({ ok: true, reason: 'Guest paid cash at the desk' })
  })
})
