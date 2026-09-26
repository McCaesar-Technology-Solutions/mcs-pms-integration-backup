import type { Metadata, Viewport } from 'next'
import { headers } from 'next/headers'
import { Analytics } from '@vercel/analytics/next'
import { Cormorant_Garamond, DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google'
import { Toaster } from 'sonner'
import { AppProviders } from '@/components/providers/app-providers'
import {
  getDemoProductName,
  getDemoProductTagline,
  isDemoMode,
} from '@/lib/demo/enabled'
import { ROOMTRAL_BRAND } from '@/lib/demo/brand'
import './globals.css'

const dmSans = DM_Sans({ variable: '--font-dm-sans', subsets: ['latin'] })
const cormorant = Cormorant_Garamond({
  variable: '--font-cormorant',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
})
const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
})
/** Brand Identity Book §07 — Plus Jakarta Sans for Roomtral demo */
const plusJakarta = Plus_Jakarta_Sans({
  variable: '--font-body-demo',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
})

const demo = isDemoMode()
const demoName = getDemoProductName()
const demoTagline = getDemoProductTagline()

export const metadata: Metadata = demo
  ? {
      title: `${demoName} — demo`,
      description: `${ROOMTRAL_BRAND.descriptor}. ${demoTagline}`,
      icons: {
        icon: [
          { url: ROOMTRAL_BRAND.icon32, sizes: '32x32', type: 'image/png' },
          { url: ROOMTRAL_BRAND.icon192, sizes: '192x192', type: 'image/png' },
          { url: ROOMTRAL_BRAND.icon512, sizes: '512x512', type: 'image/png' },
        ],
        apple: [{ url: ROOMTRAL_BRAND.appleIcon, sizes: '180x180', type: 'image/png' }],
      },
      openGraph: {
        title: demoName,
        description: demoTagline,
        type: 'website',
        images: [{ url: ROOMTRAL_BRAND.logoSrc, alt: demoName }],
      },
    }
  : {
      title: 'MOJO APARTMENTS - Property Management System',
      description: 'Professional property management system for Ghana hospitality',
      icons: {
        icon: [
          { url: '/icon.svg', type: 'image/svg+xml' },
          { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        ],
        apple: '/icons/apple-touch-icon.png',
      },
      appleWebApp: {
        capable: true,
        statusBarStyle: 'black-translucent',
        title: 'MOJO Apartments',
      },
      openGraph: {
        title: 'MOJO APARTMENTS',
        description: 'Professional property management system for Ghana hospitality',
        type: 'website',
        images: [{ url: '/icons/icon-512.png', width: 512, height: 512, alt: 'MOJO Apartments' }],
      },
    }

export const viewport: Viewport = {
  themeColor: demo ? ROOMTRAL_BRAND.brand : '#22124c',
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  // Force dynamic rendering so Next.js can stamp the per-request nonce (from the
  // request CSP header set in middleware) onto its own bootstrap scripts.
  // @vercel/analytics/next 1.6.1 does not accept a nonce prop.
  await headers()

  const fontClass = demo
    ? `${plusJakarta.variable} ${jetbrainsMono.variable}`
    : `${dmSans.variable} ${cormorant.variable} ${jetbrainsMono.variable}`

  return (
    <html
      lang="en"
      data-brand={demo ? 'roomtral' : undefined}
      className={fontClass}
      suppressHydrationWarning
    >
      <body
        className={`antialiased text-foreground ${demo ? 'font-[family-name:var(--font-body-demo)]' : 'font-sans'}`}
        suppressHydrationWarning
      >
        <AppProviders>{children}</AppProviders>
        <Analytics />
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  )
}
