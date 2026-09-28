'use client'

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'

export interface PageTab {
  id: string
  label: string
  badge?: number
  /** Softer styling for completed/secondary sections (e.g. healthy Setup). */
  muted?: boolean
}

interface PageTabShellProps {
  tabs: PageTab[]
  defaultTab?: string
  /** Map hash fragment (without #) to tab id — for deep links like #guest-feedback */
  hashToTab?: Record<string, string>
  panels: Record<string, ReactNode>
  scrollable?: boolean
  /** Stick tab nav below the app topbar while scrolling the active panel. */
  stickyNav?: boolean
  className?: string
}

function QueryTabReader({ onChange }: { onChange: (tab: string | null) => void }) {
  const searchParams = useSearchParams()
  const queryTab = searchParams.get('tab')

  useEffect(() => {
    onChange(queryTab)
  }, [onChange, queryTab])

  return null
}

export function PageTabShell({
  tabs,
  defaultTab,
  hashToTab = {},
  panels,
  scrollable = true,
  stickyNav = false,
  className,
}: PageTabShellProps) {
  const fallback = defaultTab ?? tabs[0]?.id ?? 'overview'
  const router = useRouter()
  const pathname = usePathname()
  const skipQuerySync = useRef(false)
  const [queryTab, setQueryTab] = useState<string | null>(null)
  const onQueryTab = useCallback((tab: string | null) => {
    setQueryTab(tab)
  }, [])

  const resolveNamedTab = useCallback(
    (key: string | null) => {
      if (!key) return null
      if (tabs.some((t) => t.id === key)) return key
      return hashToTab[key] ?? null
    },
    [hashToTab, tabs],
  )

  const resolveTab = useCallback(
    (hash: string) => {
      const key = hash.replace(/^#/, '').split('?')[0]
      if (!key) return fallback
      return resolveNamedTab(key) ?? fallback
    },
    [fallback, resolveNamedTab],
  )

  const [active, setActive] = useState(fallback)
  const [scrollToId, setScrollToId] = useState<string | null>(null)
  const resolveNamedTabRef = useRef(resolveNamedTab)
  resolveNamedTabRef.current = resolveNamedTab

  const syncFromHash = useCallback(() => {
    const hash = window.location.hash
    const tab = resolveTab(hash)
    setActive(tab)

    const anchor = hash.replace(/^#/, '').split('?')[0]
    setScrollToId(anchor && anchor !== tab ? anchor : null)
  }, [resolveTab])

  const syncFromHashRef = useRef(syncFromHash)
  syncFromHashRef.current = syncFromHash

  useEffect(() => {
    if (skipQuerySync.current) {
      skipQuerySync.current = false
      return
    }

    const fromQuery = resolveNamedTabRef.current(queryTab)
    if (fromQuery) {
      setActive(fromQuery)
      setScrollToId(null)
      return
    }

    syncFromHashRef.current()
  }, [queryTab])

  useEffect(() => {
    const onHashChange = () => {
      if (new URLSearchParams(window.location.search).get('tab')) return
      syncFromHash()
    }

    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [syncFromHash])

  useEffect(() => {
    if (!scrollToId) return
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const tryScroll = () => {
      const el = document.getElementById(scrollToId)
      if (!el) return false
      el.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      })
      return true
    }
    if (tryScroll()) return
    const frame = window.requestAnimationFrame(() => {
      tryScroll()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [active, scrollToId])

  function selectTab(id: string) {
    setActive(id)
    const params = new URLSearchParams(window.location.search)
    if (params.has('tab')) {
      params.delete('tab')
      const qs = params.toString()
      skipQuerySync.current = true
      router.replace(`${pathname}${qs ? `?${qs}` : ''}#${id}`, { scroll: false })
    } else {
      window.history.replaceState(null, '', `#${id}`)
    }
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
  }

  return (
    <div className={className}>
      <Suspense fallback={null}>
        <QueryTabReader onChange={onQueryTab} />
      </Suspense>
      <nav
        className={[
          'page-tab-nav',
          scrollable ? 'page-tab-nav--scroll' : '',
          stickyNav ? 'page-tab-nav--sticky' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        role="tablist"
        aria-label="Page sections"
      >
        {tabs.map((tab) => {
          const selected = active === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`tabpanel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              className={[
                'page-tab-nav__item',
                selected ? 'page-tab-nav__item--active' : '',
                !selected && tab.muted ? 'page-tab-nav__item--muted' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              <span>{tab.label}</span>
              {tab.badge != null && tab.badge > 0 && (
                <span className="page-tab-nav__badge">{tab.badge > 99 ? '99+' : tab.badge}</span>
              )}
            </button>
          )
        })}
      </nav>

      <div
        role="tabpanel"
        id={`tabpanel-${active}`}
        aria-labelledby={`tab-${active}`}
        className="mt-4 space-y-4 sm:mt-6 sm:space-y-6 dashboard-tab-panel"
      >
        {panels[active]}
      </div>
    </div>
  )
}
