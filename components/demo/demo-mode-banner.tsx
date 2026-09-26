'use client'

import { exitDemoPersona } from '@/app/actions/demo'

/** Quiet chip so a demo session is obvious without a full-width bar. */
export function DemoModeBanner() {
  return (
    <div
      className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--muted)] py-1 pl-3 pr-1 shadow-elevation-1"
      role="group"
      aria-label="Sample data only. Changes are not saved."
    >
      <span className="text-xs font-semibold text-[var(--primary)]">Sample</span>
      <form action={exitDemoPersona}>
        <button
          type="submit"
          className="rounded-full px-2.5 py-1 text-xs font-semibold text-[var(--primary)] transition hover:bg-white"
        >
          Switch role
        </button>
      </form>
    </div>
  )
}
