import { roundMoney } from '@/lib/payroll/calculate'
import type { PayCycle } from '@/lib/payroll/types'

/**
 * 2026 GRA monthly PAYE band widths (GHS) and rates.
 * Non-monthly cycles convert chargeable income to a monthly equivalent, apply these
 * bands, then scale tax back (12/52 weekly, 12/26 biweekly).
 */
export const PAYE_MONTHLY_BANDS: ReadonlyArray<{ width: number; rate: number }> = [
  { width: 490, rate: 0 },
  { width: 110, rate: 0.05 },
  { width: 130, rate: 0.1 },
  { width: 3166.67, rate: 0.175 },
  { width: 16000, rate: 0.25 },
  { width: 30520, rate: 0.3 },
  { width: Number.POSITIVE_INFINITY, rate: 0.35 },
]

export function payeBandScale(cycle: PayCycle): number {
  if (cycle === 'weekly') return 12 / 52
  if (cycle === 'biweekly') return 12 / 26
  return 1
}

export function computeChargeableIncome(
  gross: number,
  ssnitEmployee: number,
  provident = 0,
): number {
  return roundMoney(
    Math.max(
      0,
      roundMoney(gross) - Math.max(0, ssnitEmployee) - Math.max(0, provident),
    ),
  )
}

function applyMonthlyBands(chargeable: number): number {
  let remaining = Math.max(0, roundMoney(chargeable))
  if (remaining === 0) return 0

  let tax = 0
  for (const band of PAYE_MONTHLY_BANDS) {
    if (remaining <= 0) break
    const width = Number.isFinite(band.width) ? band.width : remaining
    const slice = Math.min(remaining, width)
    tax += slice * band.rate
    remaining = roundMoney(remaining - slice)
  }
  return roundMoney(tax)
}

export function computePaye(chargeableIncome: number, cycle: PayCycle = 'monthly'): number {
  const chargeable = Math.max(0, roundMoney(chargeableIncome))
  if (chargeable === 0) return 0
  const scale = payeBandScale(cycle)
  if (scale === 1) return applyMonthlyBands(chargeable)
  const monthlyEquivalent = roundMoney(chargeable / scale)
  return roundMoney(applyMonthlyBands(monthlyEquivalent) * scale)
}
