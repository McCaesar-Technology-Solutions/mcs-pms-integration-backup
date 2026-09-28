'use server'

import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import {
  DEMO_PERSONAS,
  DEMO_ROLE_COOKIE,
  type DemoPersona,
  isDemoPersona,
} from '@/lib/demo/constants'
import { isDemoMode } from '@/lib/demo/enabled'
import { demoPropertySnapshot } from '@/lib/demo/browser-property'
import { demoCookieOptions, getDemoPersona } from '@/lib/demo/session'

export async function enterDemoPersona(
  persona: DemoPersona,
): Promise<{ ok: true; href: string } | { ok: false; error: string }> {
  if (!isDemoMode()) {
    return { ok: false, error: 'Demo mode is not enabled.' }
  }
  if (!isDemoPersona(persona)) {
    return { ok: false, error: 'Unknown persona.' }
  }

  const entry = DEMO_PERSONAS.find((p) => p.role === persona)
  if (!entry) {
    return { ok: false, error: 'Unknown persona.' }
  }

  const store = await cookies()
  store.set(DEMO_ROLE_COOKIE, persona, demoCookieOptions())

  return { ok: true, href: entry.href }
}

export async function exitDemoPersona(): Promise<void> {
  if (!isDemoMode()) return
  const store = await cookies()
  store.delete(DEMO_ROLE_COOKIE)
  redirect('/?fresh=1')
}

/** HttpOnly persona → fixture hotels for client PropertyProvider. */
export async function loadDemoPropertyContext() {
  if (!isDemoMode()) {
    return { ok: false as const }
  }
  const persona = await getDemoPersona()
  const snapshot = demoPropertySnapshot(persona)
  return { ok: true as const, persona, ...snapshot }
}
