const PUBLIC_CODES = new Set([
  'NOT_FOUND',
  'INVALID',
  'INVALID_STATUS',
  'INVALID_DATES',
  'ROOM_UNAVAILABLE',
  'HOLD_NOT_VERIFIED',
  'DATES_NOT_VERIFIED',
])

/** Domain messages are safe. Database and driver errors stay off the wire. */
export function websiteSyncPublicError(code: string | undefined, error: string): string {
  if (code && PUBLIC_CODES.has(code)) return error
  return 'The reservation could not be updated.'
}
