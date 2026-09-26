import { parseRequiredStayNote } from '@/lib/reservations/lifecycle'

export function requireAuditReason(
  value: string | null | undefined,
  emptyMessage = 'Add a short reason.',
): { ok: true; reason: string } | { ok: false; error: string } {
  const parsed = parseRequiredStayNote(value ?? '', emptyMessage)
  if (!parsed.ok) return parsed
  return { ok: true, reason: parsed.note }
}
