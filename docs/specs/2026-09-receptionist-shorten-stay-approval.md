# SPEC: Receptionist shorten-stay approval

Status: In progress  
Loop: Full  
ADRs: `0003` desk payments; `0005` server actions for PMS CRUD

## Problem

A receptionist can currently shorten an in-house stay directly. That operation
changes the reservation end date, access validity, invoices, credit, and the
reservation total, so a manager must approve it first.

## Constraints

- `hotel_id` and verified server-side staff roles remain the authorization
  boundary. The browser supplies only identifiers and a proposed date.
- The existing append-only `reservation_events` ledger records requests and
  decisions; no separate approval store or public API is introduced.
- A request never changes a reservation, invoice, payment balance, guest
  access, or total. Only a manager/owner approval invokes the existing,
  server-calculated `reduceStay` workflow.
- The requested date is reloaded from the event ledger and revalidated at
  approval time. A stale, malformed, cross-hotel, or already decided request
  cannot alter a stay.

## Acceptance criteria

- [x] Receptionists can create, and cancel their own, valid pending requests.
- [x] Managers/owners can approve or reject a pending request for their hotel.
- [x] Receptionists cannot invoke direct shorten-stay billing actions.
- [x] Requests and decisions record the actor and immutable date payload.
- [x] Approval uses the stored requested date and preserves the existing
  invoice/total reconciliation path.
- [x] Receptionist and manager screens expose the request and decision flow.

## Test plan

- Unit: event-ledger request resolution, including decided and malformed events.
- Action/manual: cross-hotel and role denial; request has no financial effect;
  approval revalidates stale dates; approval and rejection cannot be repeated.
- Regression: focused shorten-stay invoice, payment, and total-rollup tests.
