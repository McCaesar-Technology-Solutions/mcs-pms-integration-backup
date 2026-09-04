'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { BarChart3, ChevronRight, Users, Wallet } from 'lucide-react'
import { AnimatedMetric } from '@/components/dashboard/animated-metric'
import { DataEmptyState } from '@/components/dashboard/data-empty-state'
import { MiniSparkline, sparklineHasSignal } from '@/components/dashboard/mini-sparkline'
import { OccupancySnapshot } from '@/components/dashboard/occupancy-snapshot'
import { TrendBadge } from '@/components/dashboard/trend-badge'
import {
  resolveRevenueMonthSelection,
  type RevenueTrend,
} from '@/lib/data/overview'
import type { OccupancyToday } from '@/lib/data/occupancy'
import type { KPIMetrics } from '@/types'

interface KPICardsProps {
  metrics?: KPIMetrics
  revenueTrend?: RevenueTrend
  revenueSparkline?: number[]
  bookingsSparkline?: number[]
  occupancyToday?: OccupancyToday
  occupancySparkline?: number[]
  showRevenue?: boolean
  compactMetrics?: boolean
  aside?: ReactNode
  roomsHref?: string
  analyticsHref?: string
  billingHref?: string
  /** Initial period from ?period= — YYYY-MM or legacy mtd|last_month|ytd */
  initialPeriod?: string
}

function money(n: number) {
  return `₵${Math.round(n).toLocaleString()}`
}

function resolveMonthView(trend: RevenueTrend, monthKey: string, isCurrent: boolean) {
  if (!isCurrent) {
    const snap = trend.historyMonths.find((m) => m.monthKey === monthKey)
    if (snap) {
      return {
        label: snap.label,
        amount: snap.amount,
        revPar: snap.revPar,
        revParScope: snap.label,
        changePercent: snap.changePercent,
        changeLabel: snap.compareLabel,
        compareLabel: snap.compareLabel,
        compareAmount: snap.compareAmount,
        showBaselineHint: snap.changePercent == null,
        historical: true as const,
      }
    }
  }
  return {
    label: trend.thisMonthLabel,
    amount: trend.thisMonth,
    revPar: trend.revPar,
    revParScope: 'MTD',
    changePercent: trend.changePercent,
    changeLabel: trend.lastMonthLabel,
    compareLabel: trend.lastMonthLabel,
    compareAmount: trend.lastMonth,
    showBaselineHint: trend.changePercent == null,
    historical: false as const,
  }
}

/** Persist YYYY-MM in the URL; omit param when viewing the live current month. */
function syncMonthInUrl(monthKey: string, currentKey: string) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (monthKey === currentKey) url.searchParams.delete('period')
  else url.searchParams.set('period', monthKey)
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}

function RevenueBanner({
  metrics,
  revenueTrend,
  revenueSparkline,
  analyticsHref = '/owner/analytics',
  initialPeriod,
}: {
  metrics: KPIMetrics
  revenueTrend?: RevenueTrend
  revenueSparkline?: number[]
  analyticsHref?: string
  initialPeriod?: string
}) {
  const boot = resolveRevenueMonthSelection(initialPeriod)
  const [monthKey, setMonthKey] = useState(boot.monthKey)

  useEffect(() => {
    if (!revenueTrend) return
    const resolved = resolveRevenueMonthSelection(initialPeriod)
    // Always normalize the URL on mount: strip ?period= when viewing the live
    // current month so a stale ?period=2026-09 cannot become “historical”
    // September after the calendar rolls to October.
    syncMonthInUrl(resolved.monthKey, revenueTrend.thisMonthKey)
    setMonthKey(resolved.monthKey)
    // Mount-only URL normalize from server initialPeriod.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional
  }, [])

  if (!revenueTrend) {
    return (
      <div className="kpi-card kpi-card--revenue h-full">
        <div className="kpi-card--revenue__body h-full">
          <p className="kpi-card__label">Revenue</p>
          <div className="kpi-card--revenue__hero">
            <p className="kpi-card__value kpi-card__value--revenue">
              <AnimatedMetric value={metrics.totalRevenue} format={money} />
            </p>
          </div>
          <p className="kpi-card__subtext mt-3">All time</p>
        </div>
      </div>
    )
  }

  // Local binding so nested handlers see a definite RevenueTrend (TS does not
  // narrow optional props through closures).
  const trend = revenueTrend
  const isCurrent = monthKey === trend.thisMonthKey
  const view = resolveMonthView(trend, monthKey, isCurrent)
  const showRevenueSpark = sparklineHasSignal(revenueSparkline)
  const showCompare =
    view.compareAmount > 0 || view.amount > 0 || metrics.totalRevenue > 0

  function selectCurrent() {
    setMonthKey(trend.thisMonthKey)
    syncMonthInUrl(trend.thisMonthKey, trend.thisMonthKey)
  }

  function selectHistoryMonth(nextKey: string) {
    if (!nextKey || nextKey === trend.thisMonthKey) {
      selectCurrent()
      return
    }
    setMonthKey(nextKey)
    syncMonthInUrl(nextKey, trend.thisMonthKey)
  }

  const historyOptions = trend.historyMonths

  return (
    <div className="kpi-card kpi-card--revenue h-full">
      <div className="kpi-card--revenue__body h-full">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="kpi-card__label mb-0">{view.label}</p>
              {view.historical ? (
                <span className="status-pill status-pill--neutral">Historical</span>
              ) : null}
            </div>
            {view.historical ? (
              <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
                Browsing a past month — live totals stay on {trend.thisMonthLabel}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {view.historical ? (
              <button
                type="button"
                onClick={selectCurrent}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary"
              >
                Back to {trend.thisMonthLabel}
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : null}
            {historyOptions.length > 0 ? (
              <select
                id="revenue-history-month"
                value={view.historical ? monthKey : ''}
                onChange={(e) => selectHistoryMonth(e.target.value)}
                className="app-field app-field--compact max-w-[11rem] text-xs font-medium text-muted-foreground"
                aria-label="Earlier months"
              >
                <option value="">
                  {view.historical ? 'Switch month' : 'Earlier months'}
                </option>
                {historyOptions.map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.label}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </div>

        <div className="kpi-card--revenue__hero">
          <p className="kpi-card__value kpi-card__value--revenue">
            <AnimatedMetric value={view.amount} format={money} />
          </p>
        </div>

        {/* 14-day sparkline is a live rolling window — hide while browsing history */}
        {!view.historical && revenueSparkline ? (
          showRevenueSpark ? (
            <div className="mt-3" title="Paid revenue · last 14 days">
              <MiniSparkline
                values={revenueSparkline}
                tone="gold"
                className="kpi-sparkline--banner"
              />
              <p className="kpi-card__subtext mt-1.5">Paid · last 14 days</p>
            </div>
          ) : (
            <p className="kpi-card__subtext mt-3">No paid invoices in the last 14 days</p>
          )
        ) : null}

        <div className="kpi-card--revenue__meta">
          <p className="kpi-card__subtext">
            RevPAR {money(view.revPar)}
            <span className="opacity-70">
              {' '}
              · {view.historical ? 'full month' : view.revParScope}
            </span>
          </p>
          {view.changePercent != null && view.changeLabel ? (
            <TrendBadge value={view.changePercent} label={`vs ${view.changeLabel}`} />
          ) : view.showBaselineHint ? (
            <span className="kpi-card__subtext">No prior baseline</span>
          ) : null}
        </div>

        {showCompare && (
          <div className="kpi-card--revenue__compare">
            <div className="kpi-metric-pill">
              <p className="kpi-metric-pill__label">{view.compareLabel}</p>
              <p className="kpi-metric-pill__value">{money(view.compareAmount)}</p>
            </div>
            {view.historical ? (
              <button
                type="button"
                onClick={selectCurrent}
                className="kpi-metric-pill w-full cursor-pointer text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/25"
              >
                <p className="kpi-metric-pill__label">
                  {trend.thisMonthLabel}
                  <span className="ml-1 font-medium opacity-70">· live</span>
                </p>
                <p className="kpi-metric-pill__value">{money(trend.thisMonth)}</p>
              </button>
            ) : (
              <div className="kpi-metric-pill">
                <p className="kpi-metric-pill__label">All time</p>
                <p className="kpi-metric-pill__value">{money(metrics.totalRevenue)}</p>
              </div>
            )}
          </div>
        )}

        <Link
          href={analyticsHref}
          className="occupancy-hero__link mt-auto pt-3 inline-flex items-center gap-1 text-xs font-semibold text-primary"
        >
          View trends
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  )
}

function MetricTile({
  label,
  value,
  rawValue,
  formatValue,
  subtext,
  warning,
  tone = 'bookings',
  href,
  sparkline,
  sparkTone = 'primary',
}: {
  label: string
  value: string
  rawValue?: number
  formatValue?: (n: number) => string
  subtext: string
  warning?: boolean
  tone?: 'bookings' | 'balance' | 'rate'
  href?: string
  sparkline?: number[]
  sparkTone?: 'primary' | 'gold' | 'emerald' | 'amber' | 'teal' | 'slate' | 'sky'
}) {
  const toneClass = warning
    ? 'kpi-card--tile-tone-balance-warn'
    : tone === 'bookings'
      ? 'kpi-card--tile-tone-bookings'
      : tone === 'balance'
        ? 'kpi-card--tile-tone-balance-ok'
        : 'kpi-card--tile-tone-rate'

  const Icon = tone === 'bookings' ? Users : tone === 'balance' ? Wallet : BarChart3
  const badgeClass = warning
    ? 'kpi-card__icon-badge--balance-warn'
    : `kpi-card__icon-badge--${tone}`

  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="kpi-card__label">{label}</p>
        <div className={`kpi-card__icon-badge ${badgeClass}`}>
          <Icon className="h-4 w-4" strokeWidth={2.25} aria-hidden />
        </div>
      </div>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className="kpi-card__value kpi-card__value--tile-sm">
          {rawValue != null && formatValue ? (
            <AnimatedMetric value={rawValue} format={formatValue} />
          ) : (
            value
          )}
        </p>
        {sparklineHasSignal(sparkline) ? (
          <MiniSparkline values={sparkline!} tone={sparkTone} />
        ) : null}
      </div>
      <p className="kpi-card__subtext mt-auto pt-2">{subtext}</p>
    </>
  )

  const className = `kpi-card kpi-card--tile kpi-card--tile-elevated kpi-card--tile-compact ${toneClass}`

  if (href) {
    return (
      <Link href={href} className={`${className} block no-underline`}>
        {inner}
      </Link>
    )
  }

  return <div className={className}>{inner}</div>
}

export function KPICards({
  metrics,
  revenueTrend,
  revenueSparkline,
  bookingsSparkline,
  occupancyToday,
  occupancySparkline,
  showRevenue = true,
  compactMetrics = false,
  aside,
  roomsHref = '/owner/rooms',
  analyticsHref = '/owner/analytics',
  billingHref,
  initialPeriod,
}: KPICardsProps) {
  if (!metrics) {
    return (
      <DataEmptyState
        icon={BarChart3}
        title="No metrics yet"
        message="Add reservations and room data to see revenue and booking trends here."
      />
    )
  }

  const m = metrics
  const balanceWarning = m.outstandingBalance > 0

  const supportingTiles = (
    <div
      className={`grid gap-3 ${
        compactMetrics ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-3'
      }`}
    >
      <MetricTile
        label="Avg. nightly rate"
        value={`₵${m.averageNightlyRate}`}
        rawValue={m.averageNightlyRate}
        formatValue={(n) => `₵${Math.round(n).toLocaleString()}`}
        subtext="Average daily rate"
        tone="rate"
      />
      <MetricTile
        label="Active bookings"
        value={m.totalBookings.toString()}
        rawValue={m.totalBookings}
        formatValue={(n) => Math.round(n).toString()}
        subtext={`${m.totalGuests} guest${m.totalGuests === 1 ? '' : 's'}`}
        tone="bookings"
        sparkline={bookingsSparkline}
        sparkTone="primary"
      />
      <MetricTile
        label="Unpaid balances"
        value={`₵${m.outstandingBalance.toLocaleString()}`}
        rawValue={m.outstandingBalance}
        formatValue={(n) => `₵${Math.round(n).toLocaleString()}`}
        subtext={
          m.outstandingCount > 0
            ? `${m.outstandingCount} invoice${m.outstandingCount === 1 ? '' : 's'} due`
            : 'All settled'
        }
        warning={balanceWarning}
        tone="balance"
        href={billingHref}
      />
    </div>
  )

  if (!showRevenue) {
    return (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <MetricTile
          label="Typical room rate"
          value={`₵${m.averageNightlyRate}`}
          subtext="List price benchmark"
          tone="rate"
        />
        <MetricTile
          label="Active bookings"
          value={m.totalBookings.toString()}
          rawValue={m.totalBookings}
          formatValue={(n) => Math.round(n).toString()}
          subtext={`${m.totalGuests} guest${m.totalGuests === 1 ? '' : 's'} on record`}
          tone="bookings"
          sparkline={bookingsSparkline}
          sparkTone="primary"
        />
        <MetricTile
          label="Unpaid balances"
          value={`₵${m.outstandingBalance.toLocaleString()}`}
          rawValue={m.outstandingBalance}
          formatValue={(n) => `₵${Math.round(n).toLocaleString()}`}
          subtext={
            m.outstandingCount > 0
              ? `${m.outstandingCount} invoice${m.outstandingCount === 1 ? '' : 's'} awaiting payment`
              : 'All guest balances settled'
          }
          warning={balanceWarning}
          tone="balance"
          href={billingHref}
        />
      </div>
    )
  }

  const main = (
    <div className="space-y-3">
      <div className="dashboard-hero-metrics">
        <RevenueBanner
          metrics={m}
          revenueTrend={revenueTrend}
          revenueSparkline={revenueSparkline}
          analyticsHref={analyticsHref}
          initialPeriod={initialPeriod}
        />
        <OccupancySnapshot
          occupancy={occupancyToday}
          trend={occupancySparkline}
          roomsHref={roomsHref}
        />
      </div>
      {supportingTiles}
    </div>
  )

  if (!aside) return main

  return (
    <div className="dashboard-bento">
      <div className="dashboard-bento__main">{main}</div>
      <div className="dashboard-bento__aside">{aside}</div>
    </div>
  )
}
