'use client'

import { exitDemoPersona } from '@/app/actions/demo'

/** Persistent strip so investors always know they are in the fixture playground. */
export function DemoModeBanner() {
  return (
    <div className="flex items-center justify-between gap-3 bg-amber-500/95 px-4 py-2 text-sm text-amber-950">
      <p className="min-w-0 font-medium">
        Demo mode — sample data only. Changes are not saved.
      </p>
      <form action={exitDemoPersona}>
        <button
          type="submit"
          className="shrink-0 rounded-lg bg-amber-950/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide hover:bg-amber-950/25"
        >
          Switch role
        </button>
      </form>
    </div>
  )
}
