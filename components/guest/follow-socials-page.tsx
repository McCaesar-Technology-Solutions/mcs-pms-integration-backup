import { ExternalLink } from 'lucide-react'
import { PortalBrand } from '@/components/brand/portal-brand'
import {
  googleReviewLabelForHotelName,
  googleReviewUrlForHotelName,
  MOJO_SOCIAL_LINKS,
} from '@/lib/marketing/mojo-socials'

function ExternalLinkRow({
  href,
  label,
  hint,
}: {
  href: string
  label: string
  hint?: string
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-center justify-between gap-3 rounded-2xl bg-background/70 px-4 py-3.5 shadow-elevation-1 transition-shadow hover:shadow-elevation-2"
    >
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        {hint ? <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </a>
  )
}

export function FollowSocialsPage({ hotelName }: { hotelName: string }) {
  const reviewUrl = googleReviewUrlForHotelName(hotelName)
  const reviewLabel = googleReviewLabelForHotelName(hotelName)

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-10">
      <PortalBrand />
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">After your stay</p>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Thank you for staying with us</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {hotelName} — follow Mojo on socials, then leave a Google review for this property.
        </p>
      </header>

      <section className="surface-card p-5">
        <h2 className="mb-3 text-sm font-medium text-foreground">Review us on Google</h2>
        <a
          href={reviewUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground shadow-elevation-2"
        >
          Write a Google review
          <ExternalLink className="size-4" aria-hidden />
        </a>
        <p className="mt-2 text-center text-xs text-muted-foreground">{reviewLabel}</p>
      </section>

      <section className="surface-card p-5">
        <h2 className="mb-3 text-sm font-medium text-foreground">Mojo social platforms</h2>
        <div className="soft-list space-y-2">
          <ExternalLinkRow href={MOJO_SOCIAL_LINKS.instagram} label="Instagram" hint="@mojoapartmentsgh" />
          <ExternalLinkRow href={MOJO_SOCIAL_LINKS.facebook} label="Facebook" hint="Mojo Apartment" />
          <ExternalLinkRow href={MOJO_SOCIAL_LINKS.tiktok} label="TikTok" hint="@mojoapartmentgh" />
        </div>
      </section>
    </main>
  )
}
