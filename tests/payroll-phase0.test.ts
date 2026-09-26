import { describe, expect, it } from 'vitest'
import {
  CommissionAccrualError,
  commissionEarnerEligibility,
} from '@/lib/payroll/commissions'
import { PAY_TYPE_AMOUNT_HINT, PAY_TYPE_LABELS } from '@/lib/payroll/types'

describe('commissionEarnerEligibility', () => {
  const hotelId = 'hotel-1'

  it('skips owners and inactive staff', () => {
    expect(
      commissionEarnerEligibility({ role: 'owner', is_active: true, hotel_id: hotelId }, hotelId),
    ).toBe('owner')
    expect(
      commissionEarnerEligibility(
        { role: 'technician', is_active: false, hotel_id: hotelId },
        hotelId,
      ),
    ).toBe('inactive')
  })

  it('rejects missing or other-hotel earners', () => {
    expect(commissionEarnerEligibility(null, hotelId)).toBe('earner_not_found')
    expect(
      commissionEarnerEligibility(
        { role: 'technician', is_active: true, hotel_id: 'other' },
        hotelId,
      ),
    ).toBe('earner_not_found')
  })

  it('allows active non-owner staff', () => {
    expect(
      commissionEarnerEligibility(
        { role: 'technician', is_active: true, hotel_id: hotelId },
        hotelId,
      ),
    ).toBe('ok')
  })
})

describe('CommissionAccrualError', () => {
  it('is identifiable by name for housekeeping UI', () => {
    const err = new CommissionAccrualError('failed')
    expect(err.name).toBe('CommissionAccrualError')
    expect(err.message).toBe('failed')
  })
})

describe('pay type period-amount labels', () => {
  it('describes hire proration, daily days, and hourly hours', () => {
    expect(PAY_TYPE_LABELS.salary).toMatch(/prorat/i)
    expect(PAY_TYPE_LABELS.daily).toMatch(/days/i)
    expect(PAY_TYPE_LABELS.hourly).toMatch(/hour/i)
    expect(PAY_TYPE_AMOUNT_HINT).toMatch(/hire date/i)
  })
})
