'use client'

import Image from 'next/image'
import { useTransition } from 'react'
import { enterDemoPersona } from '@/app/actions/demo'
import { DEMO_PERSONAS, type DemoPersona } from '@/lib/demo/constants'
import { getDemoLogoSrc } from '@/lib/demo/enabled'
import { ROOMTRAL_BRAND } from '@/lib/demo/brand'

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
    <div
      className="relative min-h-dvh overflow-hidden"
      style={{
        background: `radial-gradient(ellipse 90% 70% at 50% -10%, ${ROOMTRAL_BRAND.brandMist} 0%, ${ROOMTRAL_BRAND.paper} 48%, ${ROOMTRAL_BRAND.chalk} 100%)`,
        color: ROOMTRAL_BRAND.ink,
      }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage: `
            linear-gradient(to right, color-mix(in srgb, ${ROOMTRAL_BRAND.brand} 14%, transparent) 1px, transparent 1px),
            linear-gradient(to bottom, color-mix(in srgb, ${ROOMTRAL_BRAND.brand} 14%, transparent) 1px, transparent 1px)
          `,
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 80% 70% at 50% 20%, black 20%, transparent 75%)',
        }}
      />

      <main className="relative mx-auto flex min-h-dvh max-w-3xl flex-col justify-center px-6 py-16">
        <Image
          src={getDemoLogoSrc()}
          alt={productName}
          width={300}
          height={81}
          priority
          className="mb-6 h-12 w-auto sm:h-14"
        />
        <p
          className="mb-2 text-xs font-semibold uppercase tracking-[0.16em]"
          style={{ color: ROOMTRAL_BRAND.brand }}
        >
          {ROOMTRAL_BRAND.descriptor}
        </p>
        <p className="mb-3 text-base font-normal sm:text-lg" style={{ color: ROOMTRAL_BRAND.ink }}>
          {tagline}
        </p>
        <h1
          className="font-[family-name:var(--font-body-demo,system-ui)] text-4xl font-extrabold tracking-tight sm:text-5xl"
          style={{ color: ROOMTRAL_BRAND.ink }}
        >
          Interactive demo
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed sm:text-base" style={{ color: '#3d4a4c' }}>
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
                className="group w-full rounded-2xl bg-white p-5 text-left transition hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
                style={{
                  boxShadow: '0 10px 28px rgba(7,87,91,0.12)',
                  outlineColor: `${ROOMTRAL_BRAND.brand}99`,
                }}
              >
                <span
                  className="block text-lg font-semibold"
                  style={{ color: ROOMTRAL_BRAND.ink }}
                >
                  {persona.title}
                </span>
                <span className="mt-1 block text-sm leading-snug" style={{ color: '#3d4a4c' }}>
                  {persona.blurb}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {pending ? (
          <p className="mt-6 text-center text-sm" style={{ color: ROOMTRAL_BRAND.brand }} aria-live="polite">
            Opening demo…
          </p>
        ) : null}

        <p className="mt-12 text-center text-xs" style={{ color: '#3d4a4c' }}>
          {ROOMTRAL_BRAND.endorsement}
        </p>
      </main>
    </div>
  )
}
