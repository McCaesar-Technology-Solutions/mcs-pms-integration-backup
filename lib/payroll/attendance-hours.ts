import { roundMoney } from '@/lib/payroll/calculate'

export type AttendancePunch = {
  event_type: string
  occurred_at: string
}

/**
 * Pair clock_in → next clock_out chronologically and sum hours.
 * Unpaired punches are ignored. Each shift capped at 16h.
 */
export function sumPairedAttendanceHours(punches: AttendancePunch[]): number {
  const sorted = [...punches].sort(
    (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime(),
  )

  let openIn: Date | null = null
  let totalMs = 0
  const maxShiftMs = 16 * 60 * 60 * 1000

  for (const punch of sorted) {
    const at = new Date(punch.occurred_at)
    if (Number.isNaN(at.getTime())) continue

    if (punch.event_type === 'clock_in') {
      openIn = at
      continue
    }
    if (punch.event_type === 'clock_out' && openIn) {
      const delta = Math.min(maxShiftMs, Math.max(0, at.getTime() - openIn.getTime()))
      totalMs += delta
      openIn = null
    }
  }

  return roundMoney(totalMs / (60 * 60 * 1000))
}
