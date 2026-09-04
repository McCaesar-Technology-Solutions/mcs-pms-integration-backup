'use client'

import { useTransition } from 'react'
import { enterDemoPersona } from '@/app/actions/demo'
import { DEMO_PERSONAS, type DemoPersona } from '@/lib/demo/constants'

const ROLE_ACCENT: Record<DemoPersona, string> = {
  owner: 'from-amber-500/20 to-amber-600/5',
  manager: 'from-sky-500/20 to-sky-600/5',
  receptionist: 'from-emerald-500/20 to-emerald-600/5',
  technician: 'from-violet-500/20 to-violet-600/5',
  guest: 'from-rose-500/20 to-rose-600/5',
}

export function DemoRolePicker({
  productName,
  tagline,
}: {
  productName: string
  tagline: string
}) {
  const [pending, startTransition] = useTransition()

  function pick(role: DemoPersona) {
    startTransition(async () => {
      const result = await enterDemoPersona(role)
      if (result.ok) {
        window.location.assign(result.href)
      }
    })
  }

  return (
    <div className="relative min-h-dvh overflow-hidden bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[#1a1530] via-[#0f0d18] to-[#0a090e] text-white">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'radial-gradient(circle at 20% 20%, rgba(212,175,55,0.15), transparent 40%), radial-gradient(circle at 80% 0%, rgba(120,90,255,0.12), transparent 35%)',
        }}
      />

      <main className="relative mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-6 py-16">
        <p className="mb-3 text-xs font-medium uppercase tracking-[0.2em] text-white/50">
          Interactive demo
        </p>
        <h1 className="font-[family-name:var(--font-display,ui-serif)] text-4xl font-semibold tracking-tight text-white sm:text-5xl">
          {productName}
        </h1>
        <p className="mt-3 max-w-xl text-base text-white/70 sm:text-lg">{tagline}</p>
        <p className="mt-6 text-sm text-white/55">
          Pick a role. Screens use sample data — nothing is saved, and this is not connected to a live
          hotel.
        </p>

        <ul className="mt-10 grid gap-3 sm:grid-cols-2">
          {DEMO_PERSONAS.map((persona) => (
            <li key={persona.role}>
              <button
                type="button"
                disabled={pending}
                onClick={() => pick(persona.role)}
                className={`group w-full rounded-2xl bg-gradient-to-br ${ROLE_ACCENT[persona.role]} p-5 text-left shadow-[0_8px_32px_rgba(0,0,0,0.35)] transition hover:scale-[1.01] hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400/60 disabled:opacity-60`}
              >
                <span className="block text-lg font-semibold text-white">{persona.title}</span>
                <span className="mt-1 block text-sm leading-snug text-white/70">{persona.blurb}</span>
              </button>
            </li>
          ))}
        </ul>

        {pending ? (
          <p className="mt-6 text-center text-sm text-white/50" aria-live="polite">
            Opening demo…
          </p>
        ) : null}
      </main>
    </div>
  )
}
