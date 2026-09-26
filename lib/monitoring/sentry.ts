import * as Sentry from '@sentry/nextjs'
import { getSentryDsn } from '@/lib/monitoring/sentry-init-options'
import { isDemoMode } from '@/lib/demo/enabled'

export function captureException(error: unknown, context?: Record<string, unknown>): void {
  if (!getSentryDsn()) return

  Sentry.withScope((scope) => {
    scope.setTag('runtime', isDemoMode() ? 'demo' : 'live')
    if (context) {
      for (const [key, value] of Object.entries(context)) {
        scope.setExtra(key, value)
      }
    }
    Sentry.captureException(error)
  })
}

export { getSentryDsn }
