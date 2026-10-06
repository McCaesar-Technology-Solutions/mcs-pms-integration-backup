'use client'

import { useEffect } from 'react'
import { isDemoMode } from '@/lib/demo/enabled'

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    if (isDemoMode()) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) void reg.unregister()
      })
      return
    }

    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'

    if (process.env.NODE_ENV !== 'production' && !isLocalhost) return

    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Non-fatal — app works in the browser without install support
    })
  }, [])

  return null
}
