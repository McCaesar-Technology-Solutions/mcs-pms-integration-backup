import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { baseSentryOptions } from '@/lib/monitoring/sentry-init-options'

describe('Sentry runtime tag', () => {
  let demo: string | undefined
  let pub: string | undefined

  beforeEach(() => {
    demo = process.env.DEMO_MODE
    pub = process.env.NEXT_PUBLIC_DEMO_MODE
  })

  afterEach(() => {
    if (demo === undefined) delete process.env.DEMO_MODE
    else process.env.DEMO_MODE = demo
    if (pub === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE
    else process.env.NEXT_PUBLIC_DEMO_MODE = pub
  })

  it('tags live when demo is off', () => {
    delete process.env.DEMO_MODE
    delete process.env.NEXT_PUBLIC_DEMO_MODE
    expect(baseSentryOptions().initialScope.tags.runtime).toBe('live')
  })

  it('tags demo when DEMO_MODE is on', () => {
    process.env.DEMO_MODE = 'true'
    expect(baseSentryOptions().initialScope.tags.runtime).toBe('demo')
  })
})
