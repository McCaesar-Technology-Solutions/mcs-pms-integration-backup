import { roundMoney } from '@/lib/payroll/calculate'
import type { PayCycle } from '@/lib/payroll/types'

/**
 * 2026 GRA monthly PAYE band widths (GHS) and rates.
 * Weekly / biweekly runs use the same structure scaled by 12/52 and 12/26.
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

export function computeChargeableIncome(gross: number, ssnitEmployee: number): number {
  return roundMoney(Math.max(0, roundMoney(gross) - Math.max(0, ssnitEmployee)))
}

export function computePaye(chargeableIncome: number, cycle: PayCycle = 'monthly'): number {
  let remaining = Math.max(0, roundMoney(chargeableIncome))
  if (remaining === 0) return 0

  const scale = payeBandScale(cycle)
  let tax = 0
  for (const band of PAYE_MONTHLY_BANDS) {
    if (remaining <= 0) break
    const width = Number.isFinite(band.width) ? roundMoney(band.width * scale) : remaining
    const slice = Math.min(remaining, width)
    tax += slice * band.rate
    remaining = roundMoney(remaining - slice)
  }
  return roundMoney(tax)
}
