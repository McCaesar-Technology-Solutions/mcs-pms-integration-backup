'use client'

import { Suspense, useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'

const STUCK_MS = 8000

function isPlainLeftClick(event: MouseEvent) {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

function sameOriginDestination(anchor: HTMLAnchorElement): URL | null {
  const href = anchor.getAttribute('href')
  if (!href || href.startsWith('#')) return null
  if (anchor.target && anchor.target !== '_self') return null
  if (anchor.hasAttribute('download')) return null

  try {
    const url = new URL(anchor.href, window.location.href)
    if (url.origin !== window.location.origin) return null
    return url
  } catch {
    return null
  }
}

function NavigationProgressBar() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const search = searchParams.toString()
  const [active, setActive] = useState(false)

  useEffect(() => {
    setActive(false)
  }, [pathname, search])

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (!isPlainLeftClick(event)) return
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest('a')
      if (!(anchor instanceof HTMLAnchorElement)) return

      const url = sameOriginDestination(anchor)
      if (!url) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return

      setActive(true)
    }

    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setActive(false), STUCK_MS)
    return () => window.clearTimeout(timer)
  }, [active])

  if (!active) return null

  return (
    <div
      className="nav-progress"
      role="progressbar"
      aria-label="Loading page"
      aria-valuetext="Loading"
    >
      <div className="nav-progress__bar" />
    </div>
  )
}

export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressBar />
    </Suspense>
  )
}
