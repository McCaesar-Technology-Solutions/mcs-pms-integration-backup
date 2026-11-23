import { isDemoMode } from '@/lib/demo/enabled'

/** Satisfies production startup checks in Playwright. Not a Sentry project. */
export const E2E_SENTRY_PLACEHOLDER = 'https://public@o0.ingest.sentry.io/0'

export function getSentryDsn(): string | undefined {
  const dsn =
    process.env.SENTRY_DSN?.trim() ||
    process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ||
    undefined
  if (!dsn || dsn === E2E_SENTRY_PLACEHOLDER) return undefined
  return dsn
}

export function baseSentryOptions() {
  const dsn = getSentryDsn()

  return {
    dsn,
    enabled: Boolean(dsn),
    environment:
      process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
    tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
    initialScope: {
      tags: {
        runtime: isDemoMode() ? 'demo' : 'live',
      },
    },
  }
}
