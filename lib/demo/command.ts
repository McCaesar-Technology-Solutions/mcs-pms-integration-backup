/**
 * Demo command port — fail closed. Call at the top of mutating server actions.
 * Session helpers (`app/actions/demo.ts`, `signOut`) must not use this.
 */
import { DEMO_READONLY_CODE, DEMO_READONLY_MESSAGE } from '@/lib/demo/constants'
import { isDemoMode } from '@/lib/demo/enabled'

export type DemoReadonlyResult = {
  success: false
  error: string
  code: typeof DEMO_READONLY_CODE
}

export function demoReadonlyResult(): DemoReadonlyResult {
  return {
    success: false,
    error: DEMO_READONLY_MESSAGE,
    code: DEMO_READONLY_CODE,
  }
}

/** Null on live. On demo, a result the UI can toast — never throw or redirect. */
export function demoWriteBlocked(): DemoReadonlyResult | null {
  if (!isDemoMode()) return null
  return demoReadonlyResult()
}

/** Public/cron/webhook POSTs — no persist, no provider side effects. */
export function demoHttpBlocked(): { body: DemoReadonlyResult; status: 403 } | null {
  if (!isDemoMode()) return null
  return { body: demoReadonlyResult(), status: 403 }
}
