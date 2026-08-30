'use client'

import { RouteErrorFallback } from '@/components/errors/route-error-fallback'

export default function MobileError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <RouteErrorFallback
      error={error}
      reset={reset}
      boundary="mobile/error"
      homeHref="/mobile/housekeeping"
      homeLabel="Housekeeping"
    />
  )
}
