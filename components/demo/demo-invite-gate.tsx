import Image from 'next/image'
import { ROOMTRAL_BRAND } from '@/lib/demo/brand'
import { getDemoLogoSrc, getDemoProductName } from '@/lib/demo/enabled'

const PHONES = [
  { label: '+233 59 290 2976', href: 'tel:+233592902976' },
  { label: '+233 50 087 0961', href: 'tel:+233500870961' },
] as const

export function DemoInviteGate({ error }: { error?: 'expired' | 'invalid' | null }) {
  const productName = getDemoProductName()
  const message =
    error === 'expired'
      ? 'This invite has expired. Ask us for a new link.'
      : error === 'invalid'
        ? 'This invite link is not valid. Ask us to send another.'
        : 'Ask us for a link and we will open a walkthrough with sample data.'

  return (
    <div className="min-h-dvh bg-[#07575B] text-white">
      <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center px-5 py-16 sm:px-8">
        <Image
          src={getDemoLogoSrc()}
          alt={productName}
          width={300}
          height={81}
          priority
          className="h-11 w-auto max-w-full shrink-0 self-start object-contain brightness-0 invert"
        />
        <p className="mt-8 text-xs font-semibold uppercase tracking-[0.16em] text-white/70">
          Invitation
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight">The demo is by invitation.</h1>
        <p className="mt-4 text-base leading-relaxed text-white/80">{message}</p>

        <div className="mt-8 rounded-2xl bg-[#F7F9F8] p-5 text-[#202B2D] shadow-[0_18px_40px_rgba(5,30,32,0.22)]">
          <p className="text-sm font-semibold">{ROOMTRAL_BRAND.endorsement}</p>
          <ul className="mt-4 space-y-2 text-sm">
            {PHONES.map((phone) => (
              <li key={phone.href}>
                <a className="underline decoration-[#07575B]/30 underline-offset-4" href={phone.href}>
                  {phone.label}
                </a>
              </li>
            ))}
            <li>
              <a
                className="underline decoration-[#07575B]/30 underline-offset-4"
                href="mailto:info@mccaesartechnology.com"
              >
                info@mccaesartechnology.com
              </a>
            </li>
          </ul>
        </div>
      </main>
    </div>
  )
}
