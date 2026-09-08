import { addDaysISO, isIsoDateString } from '@/lib/hotel-time'

/** Max nights for an emergency gap stay (inclusive of the first night). */
export const EMERGENCY_GAP_MAX_NIGHTS = 7

export function defaultEmergencyGapCheckOut(today: string): string {
  return addDaysISO(today, 1)
}

export function maxEmergencyGapCheckOut(today: string): string {
  return addDaysISO(today, EMERGENCY_GAP_MAX_NIGHTS)
}

/**
 * Gap stay must end after today and within EMERGENCY_GAP_MAX_NIGHTS.
 * Returns normalized check-out or an error message.
 */
export function resolveEmergencyGapCheckOut(
  today: string,
  requested: string | null | undefined,
): { ok: true; checkOut: string } | { ok: false; error: string } {
  const checkOut = (requested?.trim() || defaultEmergencyGapCheckOut(today))
  if (!isIsoDateString(checkOut)) {
    return { ok: false, error: 'Enter a valid gap check-out date.' }
  }
  const minOut = defaultEmergencyGapCheckOut(today)
  const maxOut = maxEmergencyGapCheckOut(today)
  if (checkOut < minOut) {
    return { ok: false, error: 'Gap stay must cover at least tonight (check-out tomorrow or later).' }
  }
  if (checkOut > maxOut) {
    return {
      ok: false,
      error: `Gap stay can be at most ${EMERGENCY_GAP_MAX_NIGHTS} nights.`,
    }
  }
  return { ok: true, checkOut }
}
