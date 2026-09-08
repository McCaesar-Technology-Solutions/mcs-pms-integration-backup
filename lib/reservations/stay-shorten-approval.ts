import { z } from 'zod'

export const STAY_SHORTEN_REQUESTED_EVENT = 'stay_shorten_requested'
export const STAY_SHORTEN_APPROVED_EVENT = 'stay_shorten_approved'
export const STAY_SHORTEN_REJECTED_EVENT = 'stay_shorten_rejected'
export const STAY_SHORTEN_CANCELLED_EVENT = 'stay_shorten_request_cancelled'

const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const stayShortenRequestPayloadSchema = z.object({
  current_check_out: isoDateSchema,
  requested_check_out: isoDateSchema,
})

export const stayShortenDecisionPayloadSchema = z.object({
  request_event_id: z.string().uuid(),
  requested_check_out: isoDateSchema,
  reason: z.string().trim().min(1).max(200).optional(),
})

export type StayShortenApprovalEvent = {
  id: string
  event_type: string
  actor_id: string | null
  payload: unknown
  created_at: string
}

export type PendingStayShortenRequest = {
  eventId: string
  requestedCheckOut: string
  currentCheckOut: string
  requestedBy: string | null
  requestedAt: string
}

/**
 * Resolves the newest unanswered request from the append-only event ledger.
 * Invalid historical payloads never become actionable requests.
 */
export function findPendingStayShortenRequest(
  events: readonly StayShortenApprovalEvent[],
): PendingStayShortenRequest | null {
  const closedRequestIds = new Set<string>()

  for (const event of events) {
    if (
      event.event_type !== STAY_SHORTEN_APPROVED_EVENT &&
      event.event_type !== STAY_SHORTEN_REJECTED_EVENT &&
      event.event_type !== STAY_SHORTEN_CANCELLED_EVENT
    ) {
      continue
    }
    const decision = stayShortenDecisionPayloadSchema.safeParse(event.payload)
    if (decision.success) closedRequestIds.add(decision.data.request_event_id)
  }

  return events
    .filter((event) => event.event_type === STAY_SHORTEN_REQUESTED_EVENT)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .flatMap((event) => {
      if (closedRequestIds.has(event.id)) return []
      const request = stayShortenRequestPayloadSchema.safeParse(event.payload)
      if (!request.success) return []
      return [{
        eventId: event.id,
        requestedCheckOut: request.data.requested_check_out,
        currentCheckOut: request.data.current_check_out,
        requestedBy: event.actor_id,
        requestedAt: event.created_at,
      }]
    })[0] ?? null
}
