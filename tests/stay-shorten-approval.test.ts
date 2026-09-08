import { describe, expect, it } from 'vitest'
import {
  findPendingStayShortenRequest,
  STAY_SHORTEN_APPROVED_EVENT,
  STAY_SHORTEN_CANCELLED_EVENT,
  STAY_SHORTEN_REJECTED_EVENT,
  STAY_SHORTEN_REQUESTED_EVENT,
  type StayShortenApprovalEvent,
} from '@/lib/reservations/stay-shorten-approval'

const requestId = '11111111-1111-4111-8111-111111111111'
const anotherRequestId = '22222222-2222-4222-8222-222222222222'

function requested(id = requestId, created_at = '2026-09-08T10:00:00.000Z'): StayShortenApprovalEvent {
  return {
    id,
    event_type: STAY_SHORTEN_REQUESTED_EVENT,
    actor_id: '33333333-3333-4333-8333-333333333333',
    payload: { current_check_out: '2026-09-12', requested_check_out: '2026-09-10' },
    created_at,
  }
}

describe('findPendingStayShortenRequest', () => {
  it('returns the unanswered valid request', () => {
    expect(findPendingStayShortenRequest([requested()])).toMatchObject({
      eventId: requestId,
      requestedCheckOut: '2026-09-10',
    })
  })

  it('does not return a request that was approved or rejected', () => {
    const closed: StayShortenApprovalEvent = {
      id: '44444444-4444-4444-8444-444444444444',
      event_type: STAY_SHORTEN_APPROVED_EVENT,
      actor_id: '55555555-5555-4555-8555-555555555555',
      payload: { request_event_id: requestId, requested_check_out: '2026-09-10' },
      created_at: '2026-09-08T10:05:00.000Z',
    }
    const rejected: StayShortenApprovalEvent = {
      ...closed,
      id: '66666666-6666-4666-8666-666666666666',
      event_type: STAY_SHORTEN_REJECTED_EVENT,
    }

    expect(findPendingStayShortenRequest([requested(), closed])).toBeNull()
    expect(findPendingStayShortenRequest([requested(), rejected])).toBeNull()
  })

  it('does not return a request that the receptionist cancelled', () => {
    const cancelled: StayShortenApprovalEvent = {
      id: '88888888-8888-4888-8888-888888888888',
      event_type: STAY_SHORTEN_CANCELLED_EVENT,
      actor_id: '33333333-3333-4333-8333-333333333333',
      payload: { request_event_id: requestId, requested_check_out: '2026-09-10' },
      created_at: '2026-09-08T10:05:00.000Z',
    }

    expect(findPendingStayShortenRequest([requested(), cancelled])).toBeNull()
  })

  it('uses the latest unanswered request and ignores malformed payloads', () => {
    const malformed: StayShortenApprovalEvent = {
      ...requested('77777777-7777-4777-8777-777777777777', '2026-09-08T11:00:00.000Z'),
      payload: { requested_check_out: 'not-a-date' },
    }
    const latest = requested(anotherRequestId, '2026-09-08T12:00:00.000Z')

    expect(findPendingStayShortenRequest([requested(), malformed, latest])?.eventId).toBe(anotherRequestId)
  })
})
