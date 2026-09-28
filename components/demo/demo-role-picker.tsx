'use client'

import Image from 'next/image'
import { useState, useTransition, type ReactNode } from 'react'
import { enterDemoPersona } from '@/app/actions/demo'
import { DEMO_PERSONAS, type DemoPersona } from '@/lib/demo/constants'
import { getDemoLogoSrc } from '@/lib/demo/enabled'
import { ROOMTRAL_BRAND } from '@/lib/demo/brand'

const roleIcons: Record<DemoPersona, ReactNode> = {
  owner: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path d="M4 20V9.5L12 4l8 5.5V20" strokeLinejoin="round" />
      <path d="M9 20v-6h6v6" strokeLinejoin="round" />
    </svg>
  ),
  manager: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <rect x="5" y="3.5" width="14" height="17" rx="2" />
      <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4" strokeLinecap="round" />
    </svg>
  ),
  receptionist: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path d="M4 18.5V8.5A2.5 2.5 0 0 1 6.5 6h11A2.5 2.5 0 0 1 20 8.5v10" strokeLinejoin="round" />
      <path d="M3 18.5h18" strokeLinecap="round" />
      <path d="M9 11.5h6" strokeLinecap="round" />
    </svg>
  ),
  technician: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17v3h3l5.2-5.2a4 4 0 0 0 5.3-5.3L15 12l-3-3 2.5-2.5Z" strokeLinejoin="round" />
    </svg>
  ),
  guest: (
    <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
      <circle cx="12" cy="8" r="3.25" />
      <path d="M5.5 19.5c1.2-3 3.5-4.5 6.5-4.5s5.3 1.5 6.5 4.5" strokeLinecap="round" />
    </svg>
  ),
}

export function DemoRolePicker({
  productName,
  tagline,
}: {
  productName: string
  tagline: string
}) {
  const [pending, startTransition] = useTransition()
  const [active, setActive] = useState<DemoPersona | null>(null)

  function pick(role: DemoPersona) {
    setActive(role)
    startTransition(async () => {
      const result = await enterDemoPersona(role)
      if (result.ok) {
        window.location.assign(result.href)
        return
      }
      setActive(null)
    })
  }

  return (
    <div className="min-h-dvh bg-[#07575B] text-white">
      <main className="mx-auto grid min-h-dvh w-full max-w-6xl items-center gap-10 px-5 py-12 sm:px-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-16 lg:py-16">
        <div>
          <Image
            src={getDemoLogoSrc()}
            alt={productName}
            width={300}
            height={81}
            priority
            className="h-11 w-auto brightness-0 invert sm:h-12"
          />
          <p className="mt-8 text-xs font-semibold uppercase tracking-[0.16em] text-white/70">
            Interactive demo
          </p>
          <h1 className="mt-3 max-w-[12ch] text-4xl font-semibold tracking-tight sm:text-5xl">
            Choose a role.
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-white/80">
            {tagline} Sample screens only. Nothing you change is saved, and this is not a live hotel.
          </p>
          <p className="mt-10 text-sm text-white/65">{ROOMTRAL_BRAND.endorsement}</p>
        </div>

        <div className="rounded-2xl bg-[#f7f9f8] p-2 text-[#202b2d] shadow-[0_24px_60px_rgba(5,30,32,0.28)] sm:p-3">
          <ul className="flex flex-col gap-1" aria-busy={pending}>
            {DEMO_PERSONAS.map((persona) => {
              const opening = pending && active === persona.role
              return (
                <li key={persona.role}>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => pick(persona.role)}
                    className="flex w-full items-center gap-4 rounded-xl px-3 py-3.5 text-left transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#07575B] disabled:opacity-60 sm:px-4 sm:py-4"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e5f3ef] text-[#07575B]">
                      {roleIcons[persona.role]}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-semibold text-[#202b2d]">{persona.title}</span>
                      <span className="mt-0.5 block text-sm leading-snug text-[#3d4a4c]">
                        {persona.blurb}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold text-[#07575B]">
                      {opening ? 'Opening…' : 'Open'}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </main>
    </div>
  )
}
