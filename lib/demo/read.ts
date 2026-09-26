/**
 * Read port — loaders must not call `isDemoMode()` (ADR 0007 Phase 6).
 */
import { isDemoMode } from '@/lib/demo/enabled'

export const DEMO_LIVE = Symbol('demo-live')

export function demoRead<T>(factory: () => T): T | typeof DEMO_LIVE {
  if (!isDemoMode()) return DEMO_LIVE
  return factory()
}

export async function demoReadAsync<T>(
  factory: () => T | Promise<T>,
): Promise<T | typeof DEMO_LIVE> {
  if (!isDemoMode()) return DEMO_LIVE
  return factory()
}

export function isDemoHit<T>(value: T | typeof DEMO_LIVE): value is T {
  return value !== DEMO_LIVE
}
