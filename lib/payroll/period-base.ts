import { parseISODate, roundMoney, toISODate } from '@/lib/payroll/calculate'
import type { PayType } from '@/lib/payroll/types'

/** Inclusive calendar days between two YYYY-MM-DD dates. */
export function inclusiveDayCount(startIso: string, endIso: string): number {
  const start = parseISODate(startIso)
  const end = parseISODate(endIso)
  const ms = end.getTime() - start.getTime()
  if (ms < 0) return 0
  return Math.floor(ms / 86400000) + 1
}

/** First day of work in the period (hire date or period start). */
export function effectiveWorkStart(periodStart: string, hireDate: string | null | undefined): string {
  if (!hireDate) return periodStart
  return hireDate > periodStart ? hireDate : periodStart
}

/**
 * Resolve base pay for a period from pay type, stored amount, hire date, and optional hours.
 * - salary: period amount, prorated by days if hired mid-period
 * - daily: amount × days worked in period
 * - hourly: amount × attendance hours when hours > 0; else period amount (no punches)
 */
export function resolvePeriodBasePay(input: {
  payType: PayType
  baseAmount: number
  periodStart: string
  periodEnd: string
  hireDate?: string | null
  attendanceHours?: number | null
}): { basePay: number; daysWorked: number; periodDays: number; hoursUsed: number | null } {
  const rate = Math.max(0, roundMoney(input.baseAmount))
  const periodDays = inclusiveDayCount(input.periodStart, input.periodEnd)
  const workStart = effectiveWorkStart(input.periodStart, input.hireDate)
  if (workStart > input.periodEnd) {
    return { basePay: 0, daysWorked: 0, periodDays, hoursUsed: null }
  }
  const daysWorked = inclusiveDayCount(workStart, input.periodEnd)

  if (input.payType === 'daily') {
    return {
      basePay: roundMoney(rate * daysWorked),
      daysWorked,
      periodDays,
      hoursUsed: null,
    }
  }

  if (input.payType === 'hourly') {
    const hours = input.attendanceHours != null ? Math.max(0, input.attendanceHours) : 0
    if (hours > 0) {
      return {
        basePay: roundMoney(rate * hours),
        daysWorked,
        periodDays,
        hoursUsed: roundMoney(hours),
      }
    }
    // No punches — treat stored amount as period lump (same as salary path)
    const basePay =
      periodDays > 0 && daysWorked < periodDays
        ? roundMoney((rate * daysWorked) / periodDays)
        : rate
    return { basePay, daysWorked, periodDays, hoursUsed: 0 }
  }

  // salary
  const basePay =
    periodDays > 0 && daysWorked < periodDays
      ? roundMoney((rate * daysWorked) / periodDays)
      : rate
  return { basePay, daysWorked, periodDays, hoursUsed: null }
}

/** True when two inclusive date ranges overlap. */
export function dateRangesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string,
): boolean {
  return aStart <= bEnd && bStart <= aEnd
}

export function maskLast4(value: string | null | undefined): string | null {
  const trimmed = value?.replace(/\s+/g, '') ?? ''
  if (!trimmed) return null
  if (trimmed.length <= 4) return trimmed
  return `••••${trimmed.slice(-4)}`
}

export function addCalendarDays(iso: string, days: number): string {
  const d = parseISODate(iso)
  d.setDate(d.getDate() + days)
  return toISODate(d)
}
