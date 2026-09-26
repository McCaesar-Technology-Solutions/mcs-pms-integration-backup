'use client'

import { exitDemoPersona } from '@/app/actions/demo'
import { ROOMTRAL_BRAND } from '@/lib/demo/brand'

/** Persistent strip so investors always know they are in the fixture playground. */
export function DemoModeBanner() {
  return (
    <div
      className="flex items-center justify-between gap-3 px-4 py-2 text-sm text-white"
      style={{ backgroundColor: ROOMTRAL_BRAND.brand }}
    >
      <p className="min-w-0 font-medium">
        Demo mode — sample data only. Changes are not saved.
      </p>
      <form action={exitDemoPersona}>
        <button
          type="submit"
          className="shrink-0 rounded-lg px-3 py-1 text-xs font-semibold uppercase tracking-wide transition hover:bg-white/15"
          style={{ backgroundColor: 'rgba(255,255,255,0.12)' }}
        >
          Switch role
        </button>
      </form>
    </div>
  )
}
