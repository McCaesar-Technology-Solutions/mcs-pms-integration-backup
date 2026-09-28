export type CommissionEarnerSkip = 'no_earner' | 'earner_not_found' | 'owner' | 'inactive'

/** Pure gate used before inserting housekeeping commission rows. */
export function commissionEarnerEligibility(
  earner: { role: string | null; is_active: boolean | null; hotel_id?: string | null } | null,
  hotelId: string,
): CommissionEarnerSkip | 'ok' {
  if (!earner) return 'earner_not_found'
  if (earner.hotel_id != null && earner.hotel_id !== hotelId) return 'earner_not_found'
  if (earner.role === 'owner') return 'owner'
  if (earner.is_active === false) return 'inactive'
  return 'ok'
}

export class CommissionAccrualError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CommissionAccrualError'
  }
}
