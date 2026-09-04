'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { BarChart3, ChevronRight, Users, Wallet } from 'lucide-react'
import { AnimatedMetric } from '@/components/dashboard/animated-metric'
import { DataEmptyState } from '@/components/dashboard/data-empty-state'
import { MiniSparkline, sparklineHasSignal } from '@/components/dashboard/mini-sparkline'
import { OccupancySnapshot } from '@/components/dashboard/occupancy-snapshot'
import { TrendBadge } from '@/components/dashboard/trend-badge'
import {
  parseRevenuePeriod,
  type RevenuePeriodId,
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
  /** Initial period from ?period= — mtd | last_month | ytd */
  initialPeriod?: string
}

function money(n: number) {
  return `₵${Math.round(n).toLocaleString()}`
}

function resolvePeriodView(trend: RevenueTrend, period: RevenuePeriodId) {
  if (period === 'last_month') {
    return {
      label: trend.lastMonthLabel,
      amount: trend.lastMonth,
      revPar: trend.lastMonthRevPar,
      revParScope: trend.lastMonthLabel,
      changePercent: trend.lastMonthChangePercent,
      changeLabel: trend.priorMonthLabel,
      compareLabel: trend.priorMonthLabel,
      compareAmount: trend.priorMonth,
      showBaselineHint: trend.lastMonthChangePercent == null,
    }
  }
  if (period === 'ytd') {
    return {
      label: 'YTD',
      amount: trend.ytd,
      revPar: trend.ytdRevPar,
      revParScope: 'YTD',
      changePercent: null as number | null,
      changeLabel: null as string | null,
      compareLabel: trend.thisMonthLabel,
      compareAmount: trend.thisMonth,
      showBaselineHint: false,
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
  }
}

function syncPeriodInUrl(period: RevenuePeriodId) {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (period === 'mtd') url.searchParams.delete('period')
  else url.searchParams.set('period', period)
  window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
}

function RevenueBanner({
  metrics,
  revenueTrend,
  revenueSparkline,
  analyticsHref = '/owner/analytics',
  initialPeriod = 'mtd',
}: {
  metrics: KPIMetrics
  revenueTrend?: RevenueTrend
  revenueSparkline?: number[]
  analyticsHref?: string
  initialPeriod?: string
}) {
  const [period, setPeriod] = useState<RevenuePeriodId>(() => parseRevenuePeriod(initialPeriod))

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

  const view = resolvePeriodView(revenueTrend, period)
  const showRevenueSpark = sparklineHasSignal(revenueSparkline)
  const showCompare =
    view.compareAmount > 0 || view.amount > 0 || metrics.totalRevenue > 0

  const periodOptions: { id: RevenuePeriodId; label: string }[] = [
    { id: 'mtd', label: revenueTrend.thisMonthLabel },
    { id: 'last_month', label: revenueTrend.lastMonthLabel },
    { id: 'ytd', label: 'YTD' },
  ]

  function selectPeriod(next: RevenuePeriodId) {
    setPeriod(next)
    syncPeriodInUrl(next)
  }

  return (
    <div className="kpi-card kpi-card--revenue h-full">
      <div className="kpi-card--revenue__body h-full">
        <div
          className="rooms-view-toggle w-full max-w-sm"
          role="tablist"
          aria-label="Revenue period"
        >
          {periodOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={period === opt.id}
              onClick={() => selectPeriod(opt.id)}
              className={`rooms-view-toggle__btn flex-1 justify-center ${
                period === opt.id ? 'rooms-view-toggle__btn--active' : ''
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <p className="kpi-card__label mt-3">{view.label}</p>

        <div className="kpi-card--revenue__hero">
          <p className="kpi-card__value kpi-card__value--revenue">
            <AnimatedMetric value={view.amount} format={money} />
          </p>
        </div>

        {revenueSparkline ? (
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
            <span className="opacity-70"> · {view.revParScope}</span>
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
            <div className="kpi-metric-pill">
              <p className="kpi-metric-pill__label">All time</p>
              <p className="kpi-metric-pill__value">{money(metrics.totalRevenue)}</p>
            </div>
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
